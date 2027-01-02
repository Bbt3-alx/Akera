import { amount, check, field } from "./core.js";
import { moveCash, stamp } from "./treasuryCash.js";
import { approveCancellation, paymentActions, postPayment } from "./payments.js";
import { log } from "./paymentsBook.js";

// An operator reference is recorded manually. A remote deposit first collects
// GNF. Only its confirmation debits the company's FCFA till.
function input(p) {
  check(["orange", "wave"].includes(p.provider), "Opérateur inconnu.");
  const phone = field(p.phone, "Numéro", 50).replace(/[ ()-]/g, "");
  check(/^\+?\d{8,15}$/.test(phone), "Indiquez un numéro de 8 à 15 chiffres.");
  return { provider: p.provider, phone, amount: amount(p.amount) };
}

function operation(s, p, ctx, source, kind) {
  const { id, ref, at } = stamp(ctx, "MM");
  return { id, ref, at, source, kind, companyName: s.companyName, ...input(p) };
}

function add(s, row) {
  const book = (s.mobileMoney ??= { operations: [] });
  book.operations.unshift(row);
  return { id: row.id, ref: row.ref };
}

function pending(s, p) {
  const row = s.mobileMoney?.operations.find((r) => r.id === p.id && r.source === "request");
  check(row, "Demande de dépôt introuvable.", 404);
  check(row.status === "pending", "Cette demande a déjà été traitée.", 409);
  const t = s.transfers.find((item) => item.id === row.transferId);
  check(
    t?.mobileId === row.id &&
      t.correspondentId === row.correspondentId &&
      t.total === row.amount &&
      t.paid === 0 &&
      t.status === "pending" &&
      !t.code,
    "Cette demande ne correspond plus au transfert. Vérifiez le registre.",
    409,
  );
  return { row, t };
}

const referenceKey = (value) => value.toUpperCase().replace(/\s/g, "");

function confirmation(s, provider, p, ctx) {
  const operatorRef = field(p.operatorRef, "Référence opérateur", 80);
  check(
    /^[A-Za-z0-9][A-Za-z0-9 ./_-]{2,79}$/.test(operatorRef) &&
      referenceKey(operatorRef).length >= 3,
    "Vérifiez la référence opérateur.",
  );
  check(
    !s.mobileMoney?.operations.some(
      (r) =>
        r.provider === provider &&
        r.status === "confirmed" &&
        referenceKey(r.operatorRef) === referenceKey(operatorRef),
    ),
    "Cette référence a déjà été enregistrée pour cet opérateur.",
    409,
  );
  return { status: "confirmed", operatorRef, confirmedAt: ctx.now, companyName: s.companyName };
}

export const mobileActions = {
  requestMobile(s, p, ctx) {
    check(p.kind == null || p.kind === "deposit", "Seuls les dépôts peuvent être demandés.");
    const member = s.members.find((m) => m.id === ctx.memberId && m.role === "correspondent");
    check(member?.status === "active", "Établissement indisponible.", 403);
    check(
      !p.advance && (!p.currency || p.currency === "FCFA"),
      "Dépôt au comptant en FCFA requis.",
    );
    check(
      p.clientRate === (s.private.clientRates?.[member.id] ?? member.rate ?? s.settings.rate),
      "Le taux client a changé. Relisez la demande.",
      409,
    );
    const row = operation(s, p, ctx, "request", "deposit");
    const client = field(p.client, "Nom du client", 100);
    const payment = paymentActions.collectTransfer(
      s,
      {
        client,
        beneficiary: (row.provider === "orange" ? "Orange Money" : "Wave") + " · " + row.phone,
        amount: row.amount,
        currency: "FCFA",
        expectedRate: p.expectedRate,
        clientRate: p.clientRate,
        coverage: p.coverage,
        acceptLoss: p.acceptLoss,
      },
      ctx,
      row.id,
    );
    const result = add(s, {
      ...row,
      transferId: payment.id,
      transferRef: payment.ref,
      client,
      status: "pending",
      correspondentId: member.id,
      correspondentName: member.name,
    });
    return { ...result, transferId: payment.id, receiptId: payment.receiptId };
  },
  postMobile(s, p, ctx) {
    check(["deposit", "withdrawal"].includes(p.kind), "Opération inconnue.");
    const row = operation(s, p, ctx, "counter", p.kind);
    const proof = confirmation(s, row.provider, p, ctx);
    const deposit = row.kind === "deposit";
    moveCash(
      s,
      ctx,
      "main",
      deposit ? row.amount : -row.amount,
      deposit ? "Dépôt Mobile Money au guichet" : "Retrait Mobile Money au guichet",
      row.ref,
    );
    return add(s, { ...row, ...proof });
  },
  async confirmMobile(s, p, ctx) {
    const { row, t } = pending(s, p);
    const proof = confirmation(s, row.provider, p, ctx);
    await postPayment(
      s,
      t,
      ctx,
      row.amount,
      { mobileId: row.id, identityChecked: false, agreement: false },
      row.ref,
    );
    Object.assign(row, proof);
    log(t, ctx, "Dépôt Mobile Money confirmé");
    return { id: row.id, ref: row.ref };
  },
  rejectMobile(s, p, ctx) {
    const { row, t } = pending(s, p);
    const reason = field(p.reason, "Motif", 300);
    approveCancellation(s, t, ctx);
    log(t, ctx, "Dépôt Mobile Money refusé · restitution à remettre", { reason });
    Object.assign(row, { status: "rejected", reason, rejectedAt: ctx.now });
    return { id: row.id, ref: row.ref };
  },
};

export function mobileView(s, memberId, delegate) {
  const operations = (s.mobileMoney?.operations ?? []).filter((row) => {
    if (row.source !== "request" || row.correspondentId !== memberId) return false;
    if (!delegate) return true;
    return (
      delegate.permissions.includes("transfer") &&
      s.private.localAuthors?.[row.id]?.id === delegate.member.id
    );
  });
  return {
    operations: operations.map((row) => ({
      ...row,
      // Gross GNF are private. Never store them on the shared operation.
      gross: s.private.terms?.[row.transferId]?.repaid,
      ...(s.private.terms?.[row.transferId]?.refunded && { refunded: true }),
    })),
  };
}
