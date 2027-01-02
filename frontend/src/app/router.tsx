import { createBrowserRouter, Navigate } from 'react-router-dom'

import { RegisterPage } from '../features/auth/pages/RegisterPage.tsx'
import { LoginPage } from '../features/auth/pages/LoginPage.tsx'
import { VerifyEmailPage } from '../features/auth/pages/VerifyEmailPage.tsx'
import { ForgotPasswordPage } from '../features/auth/pages/ForgotPasswordPage.tsx'
import { ResetPasswordPage } from '../features/auth/pages/ResetPasswordPage.tsx'
import { DocumentationPage, PrivacyPage, TermsPage } from '../features/auth/pages/InformationPages.tsx'
import { AuditTimelinePage } from '../features/auditTimeline/pages/AuditTimelinePage.tsx'
import { CompanyCashPage } from '../features/companyCash/pages/CompanyCashPage.tsx'
import { CreateCompanyPage } from '../features/companies/pages/CreateCompanyPage.tsx'
import { CompanySelectPage } from '../features/companies/pages/CompanySelectPage.tsx'
import JoinEstablishment from '../features/collaborator/Access.tsx'
import { WelcomePage } from '../features/companies/pages/WelcomePage.tsx'
import { OnboardingReadyPage } from '../features/companies/pages/OnboardingReadyPage.tsx'
import { CorrespondentCollectionPage } from '../features/correspondentCollection/pages/CorrespondentCollectionPage.tsx'
import { DashboardPage } from '../features/dashboard/pages/DashboardPage.tsx'
import { CompanyExchangeRatePage } from '../features/exchangeRates/pages/CompanyExchangeRatePage.tsx'
import { CompanyInvitationsPage } from '../features/invitations/pages/CompanyInvitationsPage.tsx'
import { MyInvitationsPage } from '../features/invitations/pages/MyInvitationsPage.tsx'
import { JoinCompanyPage } from '../features/invitations/pages/JoinCompanyPage.tsx'
import { InvitationDetailPage } from '../features/invitations/pages/InvitationDetailPage.tsx'
import { OperationsPage } from '../features/remoteAgentPayout/pages/OperationsPage.tsx'
import { RemoteAgentPayoutPage } from '../features/remoteAgentPayout/pages/RemoteAgentPayoutPage.tsx'
import { ReconciliationPage } from '../features/reconciliation/pages/ReconciliationPage.tsx'
import { TransactionPinPage } from '../features/security/pages/TransactionPinPage.tsx'
import { CreateTransactionPage } from '../features/transactions/pages/CreateTransactionPage.tsx'
import { TransactionDetailsPage } from '../features/transactions/pages/TransactionDetailsPage.tsx'
import { TransactionSearchPage } from '../features/transactions/pages/TransactionSearchPage.tsx'
import { TransactionsPage } from '../features/transactions/pages/TransactionsPage.tsx'
import { AppLayout } from '../shared/components/AppLayout.tsx'
import { ModuleGate } from '../shared/components/ModuleGate.tsx'
import { ModulePlaceholderPage } from '../shared/components/ModulePlaceholderPage.tsx'
import { ProtectedRoute } from '../shared/components/ProtectedRoute.tsx'
import { PublicAuthRoute } from '../shared/components/PublicAuthRoute.tsx'
import { RouteErrorFallback } from '../shared/components/RouteErrorFallback.tsx'

const routeErrorElement = <RouteErrorFallback />

export const router = createBrowserRouter([
  {
    path: '/login',
    errorElement: routeErrorElement,
    element: (
      <PublicAuthRoute>
        <LoginPage />
      </PublicAuthRoute>
    ),
  },
  {
    path: '/register',
    errorElement: routeErrorElement,
    element: (
      <PublicAuthRoute>
        <RegisterPage />
      </PublicAuthRoute>
    ),
  },
  {
    path: '/verify-email',
    errorElement: routeErrorElement,
    element: (
      <PublicAuthRoute>
        <VerifyEmailPage />
      </PublicAuthRoute>
    ),
  },
  {
    path: '/forgot-password',
    errorElement: routeErrorElement,
    element: <ForgotPasswordPage />,
  },
  {
    path: '/reset-password/:token',
    errorElement: routeErrorElement,
    element: <ResetPasswordPage />,
  },
  {
    path: '/terms',
    errorElement: routeErrorElement,
    element: <TermsPage />,
  },
  {
    path: '/privacy',
    errorElement: routeErrorElement,
    element: <PrivacyPage />,
  },
  {
    path: '/docs',
    errorElement: routeErrorElement,
    element: <DocumentationPage />,
  },
  {
    path: '/settings/:section?',
    hydrateFallbackElement: <p role="status" className="p-6">Ouverture des paramètres…</p>,
    errorElement: routeErrorElement,
    lazy: async () => ({ Component: (await import('../features/settings/SettingsPage.tsx')).SettingsPage }),
  },
  {
    path: '/welcome',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <WelcomePage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/rejoindre-etablissement',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <JoinEstablishment />
      </ProtectedRoute>
    ),
  },
  {
    path: '/collaborateur/:companyId/:memberId',
    errorElement: routeErrorElement,
    lazy: async () => {
      const { default: LocalRoute } = await import('../features/collaborator/LocalRoute.tsx')
      return { element: <ProtectedRoute requireCompany={false}><LocalRoute /></ProtectedRoute> }
    },
  },
  {
    path: '/join-company',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <JoinCompanyPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/invitations/:credential',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <InvitationDetailPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/onboarding/ready',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <OnboardingReadyPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/select-company',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <CompanySelectPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/ouvrir-correspondants',
    errorElement: routeErrorElement,
    lazy: async () => {
      const { default: Opening } = await import('../features/manager/Opening.tsx')
      return { element: <ProtectedRoute requireCompany={false}><Opening /></ProtectedRoute> }
    },
  },
  {
    path: '/create-company',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <CreateCompanyPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/app/companies/new',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute requireCompany={false}>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: <CreateCompanyPage variant="embedded" />,
      },
    ],
  },
  {
    path: '/app',
    errorElement: routeErrorElement,
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: <Navigate to="/app/dashboard" replace />,
      },
      {
        path: 'dashboard',
        element: <DashboardPage />,
      },
      {
        path: 'transactions',
        element: (
          <ModuleGate moduleName="transfers">
            <TransactionsPage />
          </ModuleGate>
        ),
      },
      {
        path: 'transactions/search',
        element: (
          <ModuleGate moduleName="transfers">
            <TransactionSearchPage />
          </ModuleGate>
        ),
      },
      {
        path: 'transactions/new',
        element: (
          <ModuleGate moduleName="transfers">
            <CreateTransactionPage />
          </ModuleGate>
        ),
      },
      {
        path: 'transactions/:transactionCode',
        element: (
          <ModuleGate moduleName="transfers">
            <TransactionDetailsPage />
          </ModuleGate>
        ),
      },
      {
        path: 'collections',
        element: (
          <ModuleGate moduleName="correspondent_collections">
            <Navigate to="/app/correspondent-collections" replace />
          </ModuleGate>
        ),
      },
      {
        path: 'correspondent-collections',
        element: (
          <ModuleGate moduleName="correspondent_collections">
            <CorrespondentCollectionPage />
          </ModuleGate>
        ),
      },
      {
        path: 'account-operations',
        element: (
          <ModuleGate moduleName="account_operations">
            <ModulePlaceholderPage
              description="Les mouvements de compte et les retraits sur compte ne sont pas encore disponibles."
              title="Mouvements de compte"
            />
          </ModuleGate>
        ),
      },
      {
        path: 'remote-agent-payout',
        element: (
          <ModuleGate moduleName="remote_agent_payout">
            <RemoteAgentPayoutPage />
          </ModuleGate>
        ),
      },
      {
        path: 'operations',
        element: (
          <ModuleGate moduleName="remote_agent_payout">
            <OperationsPage />
          </ModuleGate>
        ),
      },
      {
        path: 'invitations',
        element: <MyInvitationsPage />,
      },
      {
        path: 'company/invitations',
        element: <CompanyInvitationsPage />,
      },
      {
        path: 'company/exchange-rate',
        element: (
          <ModuleGate moduleName="exchange_rate">
            <CompanyExchangeRatePage />
          </ModuleGate>
        ),
      },
      {
        path: 'company/cash',
        element: (
          <ModuleGate moduleName="company_cash">
            <CompanyCashPage />
          </ModuleGate>
        ),
      },
      {
        path: 'reconciliation',
        element: <ReconciliationPage />,
      },
      {
        path: 'audit-timeline',
        element: <AuditTimelinePage />,
      },
      {
        path: 'gold/dashboard',
        element: (
          <ModuleGate moduleName="gold_trading">
            <ModulePlaceholderPage
              description="Les indicateurs du négoce d’or sont indisponibles."
              title="Tableau de bord or"
            />
          </ModuleGate>
        ),
      },
      {
        path: 'gold/buy-operations',
        element: (
          <ModuleGate moduleName="gold_buy_operations">
            <ModulePlaceholderPage
              description="La saisie des achats d’or n’est pas encore disponible."
              title="Achats d’or"
            />
          </ModuleGate>
        ),
      },
      {
        path: 'gold/sell-operations',
        element: (
          <ModuleGate moduleName="gold_sell_operations">
            <ModulePlaceholderPage
              description="La saisie des ventes d’or n’est pas encore disponible."
              title="Ventes d’or"
            />
          </ModuleGate>
        ),
      },
      {
        path: 'gold/shipping',
        element: (
          <ModuleGate moduleName="gold_shipping">
            <ModulePlaceholderPage
              description="Le suivi des expéditions d’or n’est pas encore disponible."
              title="Expéditions d’or"
            />
          </ModuleGate>
        ),
      },
      {
        path: 'gold/payments',
        element: (
          <ModuleGate moduleName="gold_trading">
            <ModulePlaceholderPage
              description="Le suivi des règlements liés au négoce d’or est indisponible."
              title="Règlements sur l’or"
            />
          </ModuleGate>
        ),
      },
      {
        path: 'security/transaction-pin',
        element: <TransactionPinPage />,
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/app" replace />,
  },
])
