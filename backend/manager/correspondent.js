import { check } from "./core.js";
import { mobileView } from "./mobileMoney.js";
import { financeActions, financeView } from "./privateFinance.js";
import { teamActions, teamView } from "./localTeam.js";
import { reservationsFor } from "./treasuryReserves.js";
import { orderView } from "./orderClaims.js";

export function canReveal(t) {
  return (
    !!t.code && t.shareable === false && t.paid < t.total && ["pending", "partial"].includes(t.status)
  );
}

export const privateActions = {
  ...financeActions,
  ...teamActions,
  setClientRate(s, { rate }, ctx) {
    const rates = (s.private.clientRates ??= {});
    if (rate === null) delete rates[ctx.memberId];
    else {
      check(
        Number.isFinite(rate) && rate > 0 && rate * 5000 <= Number.MAX_SAFE_INTEGER,
        "Taux client invalide.",
      );
      rates[ctx.memberId] = rate;
    }
    return {};
  },
  revealCode(s, p, ctx) {
    const t = s.transfers.find((t) => t.id === p.transferId && t.correspondentId === ctx.memberId);
    check(ctx.pinVerified && t && canReveal(t), "Le code initial n’est plus disponible.", 409);
    return { code: t.code, ref: t.ref };
  },
};

const own = (values, id) => (values && Object.hasOwn(values, id) ? values[id] : undefined);
export const counterRevision = (s, memberId) => own(s.private.versions, memberId) ?? 0;

export function recordPrivate(s, memberId, event) {
  const versions = (s.private.versions ??= {});
  versions[memberId] = counterRevision(s, memberId) + 1;
  const journals = (s.private.journals ??= {});
  if (!Object.hasOwn(journals, memberId)) journals[memberId] = [];
  journals[memberId].unshift(event);
}

function pick(object, fields) {
  return Object.fromEntries(
    fields
      .split(" ")
      .filter((k) => Object.hasOwn(object, k))
      .map((k) => [k, object[k]]),
  );
}

export const refusalLabels = {
  replace: "Remplacement du bénéficiaire refusé",
  name: "Correction du nom refusée",
  amount: "Correction du montant refusée",
  cancel: "Annulation du solde refusée",
};

// Neither manager evidence nor a reusable code belongs in the counter snapshot.
function transferView(t) {
  return {
    ...pick(
      t,
      "id ref beneficiary correspondentId client at total initial paid status rate advance externalRef held companyShare previous legacyId mobileId",
    ),
    canReveal: canReveal(t),
    history: t.history.map((h) => ({
      ...pick(h, "at actor reason"),
      // A past suspension without a recorded decision cannot be classified retrospectively.
      label: own(refusalLabels, h.refusedKind) ?? h.label,
    })),
    request: t.request && pick(t.request, "kind reason at actor beneficiary total"),
  };
}

function localActor(s, memberId, event) {
  const author = own(s.private.eventAuthors, event.localEvent);
  return author?.memberId === memberId ? author.name : event.actor;
}

export function localHistory(s, memberId) {
  return s.transfers.filter((t) => t.correspondentId === memberId).map((t) => ({
    ...t,
    history: t.history.map((h) => ({ ...h, actor: localActor(s, memberId, h) })),
  }));
}

export function correspondentView(s, m, userId) {
  const local = (row) => row.correspondentId === m.id;
  const transfers = localHistory(s, m.id).map(transferView);
  const ids = new Set(transfers.map((t) => t.id));
  const rate = m.rate ?? s.settings.rate;
  const clientRate = own(s.private.clientRates, m.id);
  const journal = [...(own(s.private.journals, m.id) ?? [])];
  for (const log of s.audit) {
    const change = log.changes?.find((c) => c.currency === "GNF" && c.account === m.id);
    if (change)
      journal.push({
        ...pick(log, "id at action ref"),
        actor: localActor(s, m.id, log),
        delta: change.after - change.before,
      });
  }
  return {
    companyId: s.companyId,
    companyName: s.companyName,
    memberId: m.id,
    name: m.name,
    userId: String(userId),
    revision: s.revision,
    privateRevision: counterRevision(s, m.id),
    mobileMoney: mobileView(s, m.id),
    settings: { rate, roundGNF: s.settings.roundGNF, roundFCFA: s.settings.roundFCFA },
    clientRate: clientRate ?? rate,
    fixedRate: clientRate != null,
    transfers,
    advances: s.advances
      .filter(local)
      .map((a) => pick(a, "id transferId correspondentId client at due unrecoverable")),
    refunds: s.refunds.filter(local).map((r) => ({
      ...pick(r, "id transferId correspondentId amount at paid receipt"),
      covered: s.reserves?.entries.some((e) => e.id === r.id && e.missing === 0) ?? false,
    })),
    payments: s.payments
      .filter((p) => ids.has(p.transferId))
      .map((p) => pick(p, "at amount ref transferId actor remaining")),
    orders: s.orders.filter(local).map((o) => orderView(s, o, { userId, memberId: m.id })),
    ...reservationsFor(s, m.id),
    journal: journal.sort((a, b) => b.at.localeCompare(a.at)),
    finance: financeView(s, m.id),
    team: teamView(s, m.id),
  };
}
