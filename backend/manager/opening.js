import { createCompanyForUser } from "../services/company.service.js";
import { runTransaction } from "../utils/dbTransaction.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import Collection from "../models/CorrespondentCollection.js";
import Delivery from "../models/CorrespondentDelivery.js";
import Modification from "../models/CorrespondentModificationRequest.js";
import Invitation from "../models/CompanyInvitation.js";
import Membership from "../models/CompanyMembership.js";
import { amount, blankState, field, check, id } from "./core.js";
import { addMember, rules, storeRate, syncTeam, publishInvites } from "./team.js";
import { Book, Draft } from "./models.js";
import { initializePayments, importCollections } from "./payments.js";
import { initializeTreasury, importLegacyTreasury, rebalance } from "./treasury.js";

export function uuid(key) {
  check(
    typeof key === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(key),
    "Référence de commande invalide.",
  );
  return key;
}

export function safeInput(input, depth = 0) {
  check(depth < 16, "Données trop imbriquées.");
  if (!input || typeof input !== "object") return;
  for (const [key, value] of Object.entries(input)) {
    check(
      !/[.$]/.test(key) &&
        ![
          "__proto__",
          "constructor",
          "prototype",
          "pin",
          "transactionpin",
          "password",
          "currentpassword",
        ].includes(key.toLowerCase()),
      "Champ non autorisé.",
    );
    safeInput(value, depth + 1);
  }
}

export async function saveDraft(owner, key, { data, step, revision }) {
  uuid(key);
  check(
    data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      Number.isInteger(step) &&
      step >= 1 &&
      step <= 8,
    "Brouillon invalide.",
  );
  safeInput(data);
  check(Number.isSafeInteger(revision) && revision >= 0, "Version invalide.");
  const saved = await Draft.findOneAndUpdate(
    { owner, key, revision, company: null },
    { $set: { data, step }, $inc: { revision: 1 } },
    { upsert: revision === 0, returnDocument: "after", setDefaultsOnInsert: false },
  );
  check(saved, "Ce brouillon a déjà été modifié. Rouvrez-le.", 409);
  return { key, revision: saved.revision, step, updatedAt: saved.updatedAt };
}

function costOf(value, required) {
  const cost = Number(value ?? 0);
  check(
    Number.isFinite(cost) && cost >= 0 && cost <= Number.MAX_SAFE_INTEGER && (!required || cost > 0),
    "Renseignez le coût moyen initial des FCFA ou une estimation.",
  );
  return cost;
}

export function assertBalances(s) {
  for (const balance of [...Object.values(s.cash), ...s.members.map((m) => m.gnf ?? 0)]) {
    check(Number.isSafeInteger(balance) && balance >= 0, "Solde négatif ou montant trop élevé.", 409);
  }
  check(Number.isFinite(s.cost) && s.cost >= 0, "Coût moyen incohérent.", 409);
}

export async function activate(s, ctx) {
  s.openedAt = ctx.now;
  s.openingCash = { ...s.cash };
  s.openingGnf = Object.fromEntries(
    s.members.filter((m) => m.role === "correspondent").map((m) => [m.id, m.gnf]),
  );
  s.audit.unshift({
    id: id(),
    at: ctx.now,
    actor: ctx.actorName,
    userId: ctx.userId,
    action: "Ouverture",
    ref: s.companyId,
    changes: [
      ...Object.entries(s.cash).map(([account, after]) => ({
        account,
        before: 0,
        after,
        currency: "FCFA",
      })),
      ...Object.entries(s.openingGnf).map(([account, after]) => ({
        account,
        before: 0,
        after,
        currency: "GNF",
      })),
    ],
  });
  rebalance(s);
  assertBalances(s);
  await storeRate(s, ctx);
  await publishInvites(s, ctx);
  await Company.updateOne(
    { _id: s.companyId },
    { $set: { correspondentWorkspace: true } },
    { session: ctx.session },
  );
}

export async function openDraft(owner, key, revision) {
  uuid(key);
  return runTransaction(async (session) => {
    const d = await Draft.findOne({ owner, key }).session(session);
    check(d, "Brouillon introuvable.", 404);
    if (d.company) return { companyId: String(d.company) };
    check(d.revision === revision, "Les données ont changé. Vérifiez à nouveau l’ouverture.", 409);
    const p = d.data;
    check(
      d.step === 8 && ["new", "resume"].includes(p.mode),
      "Relisez la situation d’ouverture avant de confirmer.",
      409,
    );
    const { company } = await createCompanyForUser({
      userId: owner,
      session,
      payload: {
        name: field(p.name, "Nom"),
        contact: field(p.contact, "Contact"),
        address: field(p.address, "Adresse"),
        baseCurrency: p.baseCurrency,
        businessType: "transfer",
        transferWorkflows: ["correspondent_collection"],
      },
    });
    const s = blankState();
    s.companyId = String(company.id);
    s.companyName = company.name;
    s.settings = rules(p.settings || {});
    await syncTeam(s, session);
    const now = new Date().toISOString();
    const manager = s.members.find((m) => m.userId === owner && m.role === "manager");
    check(manager, "Gestionnaire introuvable.", 403);
    const ctx = {
      companyId: s.companyId,
      userId: owner,
      actorName: manager.name,
      memberId: manager.id,
      role: "manager",
      session,
      commandId: key,
      now,
      pinVerified: true,
      permissions: [],
    };
    check(Array.isArray(p.members), "Équipe invalide.");
    const reprise = p.mode === "resume";
    for (const member of p.members) addMember(s, reprise ? member : { ...member, cash: 0, gnf: 0 }, true);
    if (reprise) {
      s.cash.main = amount(p.cash ?? 0, "Caisse principale", true);
      s.cost = costOf(
        p.cost,
        Object.values(s.cash).some((n) => n > 0),
      );
      s.estimated = !!p.estimated;
      await initializePayments(s, p, ctx);
      await initializeTreasury(s, p, ctx);
      check(!s.transits.length || s.cost > 0, "Le coût moyen des FCFA en transit est requis.");
    }
    await activate(s, ctx);
    await Book.create([{ company: s.companyId, data: s }], { session });
    d.company = company.id;
    d.openedAt = now;
    await d.save({ session });
    return { companyId: s.companyId };
  });
}

// Existing test companies stay on the original services until the manager
// explicitly accepts the starting position. No legacy record is removed.
export async function adoptExisting(company, p, ctx) {
  const s = blankState();
  s.companyId = ctx.companyId;
  s.companyName = company.name;
  s.settings = rules(p);
  const filter = { company: company._id };
  check(
    !company.balance || company.baseCurrency === "FCFA",
    "La caisse historique doit être rapprochée en FCFA avant reprise.",
  );
  s.cash.main = amount(company.balance ?? 0, "Solde historique", true);
  s.cost = costOf(p.cost, !!company.balance);
  s.estimated = !!p.estimated;
  const pending = await Modification.exists({ ...filter, status: "pending" }).session(ctx.session);
  check(!pending, "Traitez les anciennes demandes de modification avant la reprise.", 409);
  const foreignBalance = await Membership.exists({
    ...filter,
    role: "partner",
    currency: { $ne: "GNF" },
    balance: { $ne: 0 },
  }).session(ctx.session);
  check(!foreignBalance, "Rapprochez les soldes hors GNF des partenaires avant la reprise.", 409);
  const invites = await Invitation.find({
    ...filter,
    status: "pending",
    startingBalance: { $gt: 0 },
  }).session(ctx.session);
  await syncTeam(s, ctx.session);
  for (const inv of invites) {
    check(
      inv.role === "partner" && inv.currency === "GNF",
      "Rapprochez les invitations avec solde hors GNF avant la reprise.",
      409,
    );
    const m = s.members.find((m) => m.invitationId === inv.id);
    check(m, "Invitation à rapprocher avant la reprise.", 409);
    m.gnf = amount(inv.startingBalance);
    inv.startingBalance = 0;
    await inv.save({ session: ctx.session });
  }
  const collections = await Collection.find(filter).session(ctx.session).lean();
  const deliveries = await Delivery.find(filter).session(ctx.session).lean();
  await importCollections(s, collections, ctx);
  await importLegacyTreasury(s, deliveries, ctx);
  await activate(s, ctx);
  return s;
}

export async function previewLegacy(company, session) {
  const [companyId, companyName] = [String(company._id), company.name];
  const rate = await CompanyExchangeRate.findOne({ company: companyId }).session(session).lean();
  return {
    legacy: true,
    companyId,
    companyName,
    revision: company.operationRevision ?? 0,
    cash: { main: company.balance ?? 0 },
    settings: { rate: rate?.rate ? rate.rate / 5000 : 0, roundGNF: 1, roundFCFA: 1, threshold: 0 },
  };
}
