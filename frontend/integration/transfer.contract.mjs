import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createConnection } from 'node:net'
import bcrypt from 'bcrypt'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import Company from '../../backend/models/Company.js'
import CompanyExchangeRate from '../../backend/models/CompanyExchangeRate.js'
import CompanyMembership from '../../backend/models/CompanyMembership.js'
import User from '../../backend/models/User.js'
import { createCompanyCashDeposit } from '../../backend/services/companyCash.service.js'
import { getMe, login } from '../src/features/auth/api.ts'
import { useAuthStore } from '../src/features/auth/store.ts'
import { useCompaniesStore } from '../src/features/companies/store.ts'
import {
  createTransaction, downloadReceipt, getPaymentStatus, getTransactionByCode, payTransaction,
} from '../src/features/transactions/api.ts'
import { http } from '../src/shared/api/http.ts'
import { scopedKey } from '../src/shared/financial/intentStore.ts'

let replica
let server
let redis
const password = randomBytes(24).toString('hex')
const companies = useCompaniesStore.getState()
const auth = useAuthStore.getState()

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test')
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('hex'))
  vi.stubEnv('MAILTRAP_TOKEN', 'test')
  // The API connects to Redis at import time and retries indefinitely if unavailable.
  const port = Number(process.env.AKERA_TEST_REDIS_PORT ?? 6379)
  const probe = createConnection({ host: '127.0.0.1', port })
  try {
    await once(probe, 'connect', { signal: AbortSignal.timeout(3000) })
  } catch (cause) {
    throw new Error(`Start a test Redis on 127.0.0.1:${port} or set AKERA_TEST_REDIS_PORT`, { cause })
  } finally {
    probe.destroy()
  }
  vi.stubEnv('REDIS_URL', `redis://127.0.0.1:${port}`)
  redis = (await import('../../backend/config/redis.js')).default
  const { default: app } = await import('../../backend/index.js')
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || '7.0.26' },
    replSet: { count: 1, args: process.platform === 'win32' ? [] : ['--nounixsocket'] },
  })
  // Keep index creation serial on small runners when loading the full API.
  await mongoose.connect(replica.getUri(), { autoCreate: false, autoIndex: false, maxPoolSize: 4 })
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection()
    await model.createIndexes()
  }
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  http.defaults.baseURL = `http://127.0.0.1:${server.address().port}/api/v1`
  // The fetch adapter returns a Blob in Node, matching browser downloads.
  http.defaults.adapter = 'fetch'
})

afterAll(async () => {
  auth.clearAccessToken()
  companies.clearActiveCompanyId()
  if (server) await new Promise((resolve) => server.close(resolve))
  if (redis?.isOpen) await redis.quit()
  await mongoose.disconnect()
  await replica?.stop()
  vi.unstubAllEnvs()
})

async function signIn(user) {
  auth.clearAccessToken()
  companies.clearActiveCompanyId()
  const session = await login({ email: user.email, password })
  auth.setAccessToken(session.accessToken)
  const profile = await getMe()
  expect(profile.user.id).toBe(user.id)
  return profile.memberships
}

it('uses the frontend client across login, company switches, transfer, payment and PDF download', async () => {
  const hash = await bcrypt.hash(password, 4)
  const [manager, partner] = await User.create(['manager', 'partner'].map((role) => ({
    firstName: 'Test', lastName: role, email: role + '@example.test', password: hash, isVerified: true,
  })))
  const [first, second] = await Company.create(['AA', 'BB'].map((code) => ({
    code, name: 'Company ' + code, address: 'Test', contact: 'Test',
    baseCurrency: 'FCFA', manager: manager._id,
  })))
  for (const company of [first, second]) {
    await CompanyMembership.create([
      { company: company._id, user: manager._id, role: 'manager', currency: 'FCFA' },
      { company: company._id, user: partner._id, role: 'partner', currency: 'FCFA', balance: 5000 },
    ])
  }
  await CompanyExchangeRate.create({
    company: first._id, rate: 85000, from: 'FCFA', to: 'GNF', setBy: manager._id,
  })
  await createCompanyCashDeposit({
    companyId: first._id, userId: manager._id,
    payload: { amount: 1500, currency: 'FCFA', method: 'cash', idempotencyKey: 'initial' },
  })

  const memberships = await signIn(partner)
  expect(memberships.map((item) => item.companyId).sort()).toEqual([first.id, second.id].sort())
  companies.setActiveCompanyId(first.id)
  const idempotencyKey = await scopedKey({
    company: first.id, user: partner.id, kind: 'transaction',
  }, randomUUID())
  const recover = () => http.get('/transactions/intent', { headers: { 'Idempotency-Key': idempotencyKey } })
  await expect(recover()).rejects.toMatchObject({ statusCode: 404, errorCode: 'FINANCIAL_INTENT_NOT_FOUND' })
  const transfer = await createTransaction({
    approval: { rate: 85000, partnerCurrency: 'FCFA', partnerAmount: 1000 },
    inputAmount: 17000, inputCurrency: 'GNF', beneficiaryName: 'Test Recipient', idempotencyKey,
  })
  expect(transfer).toMatchObject({ status: 'pending', partnerAmount: 1000 })
  await expect(recover()).resolves.toMatchObject({ data: { transaction: transfer } })
  companies.setActiveCompanyId(second.id)
  await expect(recover()).rejects.toMatchObject({ statusCode: 404 })
  await expect(getTransactionByCode(transfer.transactionCode)).rejects.toMatchObject({ statusCode: 404 })

  await signIn(manager)
  companies.setActiveCompanyId(first.id)
  await expect(recover()).rejects.toMatchObject({ statusCode: 404 })
  await expect(getPaymentStatus(transfer.transactionCode)).resolves.toMatchObject({
    transaction: { id: transfer.id, status: 'pending' }, receipt: null,
  })
  const payment = await payTransaction(transfer.transactionCode)
  await expect(getPaymentStatus(transfer.transactionCode)).resolves.toEqual(payment)
  expect(payment.transaction).toMatchObject({
    id: transfer.id, transactionCode: transfer.transactionCode, company: first.id, status: 'completed',
  })
  expect(payment.receipt).toMatchObject({ transaction: transfer.id, company: first.id })
  const receipt = { receiptId: payment.receipt.id, transactionCode: transfer.transactionCode }
  companies.setActiveCompanyId(second.id)
  await expect(getPaymentStatus(transfer.transactionCode)).rejects.toMatchObject({ statusCode: 404 })
  await expect(downloadReceipt(receipt)).rejects.toMatchObject({ statusCode: 404 })
  companies.setActiveCompanyId(first.id)
  await expect(downloadReceipt({ ...receipt, transactionCode: 'AA-OTHER' }))
    .rejects.toMatchObject({ statusCode: 409 })
  const pdf = await downloadReceipt(receipt)
  expect(pdf.type).toBe('application/pdf')
  expect(await pdf.slice(0, 5).text()).toBe('%PDF-')
  expect(await pdf.slice(-16).text()).toContain('%%EOF')
})
