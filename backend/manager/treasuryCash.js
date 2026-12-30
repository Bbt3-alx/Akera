import { amount, check, field, id } from "./core.js";

export function stamp(ctx, prefix) {
  const key = id();
  return {
    id: key,
    ref: prefix + "-" + key.slice(0, 10).toUpperCase(),
    at: ctx.now,
    actor: ctx.actorName,
  };
}

export function findItem(list, key, name) {
  const item = list.find((o) => o.id === key);
  check(item, name + " introuvable.", 404);
  return item;
}

export function moveCash(s, ctx, cashId, delta, kind, ref, note = "") {
  check(Object.hasOwn(s.cash, cashId), "Caisse inconnue.");
  const before = s.cash[cashId],
    after = before + delta;
  check(
    Number.isSafeInteger(delta) && Number.isSafeInteger(after) && after >= 0,
    "Montant invalide ou caisse insuffisante.",
    409,
  );
  const line = {
    id: id(),
    ref,
    at: ctx.now,
    actor: ctx.actorName,
    cashId,
    before,
    after,
    amount: delta,
    kind,
    note,
  };
  s.cash[cashId] = after;
  s.movements.push(line);
  return line;
}

function rate(value) {
  const n = Number(value);
  check(
    ["string", "number"].includes(typeof value) &&
      n > 0 &&
      Number.isFinite(n) &&
      n * 5000 <= Number.MAX_SAFE_INTEGER,
    "Coût unitaire GNF invalide.",
  );
  return n;
}

const inTransit = (t) => t.status === "pending" || t.status === "blocked";

function acquire(s, fcfa, unitCost) {
  const stock =
    Object.values(s.cash).reduce((n, v) => n + v, 0) +
    s.transits.filter(inTransit).reduce((n, t) => n + t.amount, 0);
  amount(stock + fcfa, "Stock de FCFA");
  const before = s.cost;
  s.cost = (stock * before + fcfa * unitCost) / (stock + fcfa);
  if (!stock) s.estimated = false;
  return { stock, before, cost: s.cost, unitCost };
}

const methods = { cash: "Espèces", bank: "Banque", mobile_money: "Mobile Money", other: "Autre" };

function cashDeposit(s, p, ctx) {
  const reference = field(p.reference, "Référence du dépôt", 80);
  check(typeof p.method === "string" && Object.hasOwn(methods, p.method), "Mode de dépôt invalide.");
  check(
    !s.movements.some((m) => m.ref === reference) && !s.transits.some((t) => t.ref === reference),
    "Référence déjà utilisée. Vérifiez le journal.",
    409,
  );
  const value = amount(p.amount);
  const cost = rate(p.cost || s.cost);
  const note = p.note ? field(p.note, "Note", 300) : "";
  const acquisition = acquire(s, value, cost);
  const movement = moveCash(s, ctx, "main", value, "Dépôt · " + methods[p.method], reference, note);
  movement.acquisition = acquisition;
  return { ref: reference };
}

function employee(s, key, permission) {
  const m = findItem(s.members, key, "Employé");
  check(
    m.role === "employee" && m.status === "active" && m.permissions.includes(permission),
    "Employé inactif ou non habilité.",
    403,
  );
  return m;
}

function cashSend(s, p, ctx) {
  const employeeId = employee(s, p.employeeId, "pay").id;
  const t = {
    ...stamp(ctx, "TR"),
    amount: amount(p.amount),
    employeeId,
    direction: "out",
    status: "pending",
  };
  moveCash(s, ctx, "main", -t.amount, "Envoi à un employé", t.ref);
  s.transits.push(t);
  return { id: t.id, ref: t.ref };
}

function collect(s, e, t, value, ctx) {
  check(e.received + value <= e.fcfa, "La récupération dépasse le montant dû.", 409);
  const data = acquire(s, value, e.gnf / e.fcfa);
  e.received += value;
  Object.assign(t, { amount: value, acquisition: data, collectedAt: ctx.now, collector: ctx.actorName });
  if (t.employeeId) t.status = "pending";
  else {
    Object.assign(t, {
      status: "received",
      counted: value,
      receivedAt: ctx.now,
      receiver: ctx.actorName,
    });
    moveCash(s, ctx, "main", value, "Récupération directe", t.ref);
  }
  return { id: t.id, ref: t.ref };
}

function cashPickup(s, p, ctx) {
  const e = findItem(s.exchanges, p.exchangeId, "Change");
  const employeeId = p.employeeId ? employee(s, p.employeeId, "collect").id : "";
  const requested = amount(p.amount);
  const committed = s.transits
    .filter((t) => t.exchangeId === e.id && t.status === "requested")
    .reduce((sum, t) => sum + t.requested, 0);
  check(
    requested <= e.fcfa - e.received - committed,
    "Montant déjà collecté ou confié à un employé.",
    409,
  );
  const t = {
    ...stamp(ctx, "RC"),
    employeeId,
    exchangeId: e.id,
    direction: "in",
    amount: 0,
    requested,
    status: "requested",
  };
  s.transits.push(t);
  if (!employeeId) return collect(s, e, t, requested, ctx);
  return { id: t.id, ref: t.ref };
}

function cashCollect(s, p, ctx) {
  const t = findItem(s.transits, p.id, "Récupération");
  check(t.employeeId === ctx.memberId && ctx.role === "employee", "Collecteur non autorisé.", 403);
  check(t.status === "requested", "Demande déjà traitée.", 409);
  const value = amount(p.amount);
  check(value <= t.requested, "Montant supérieur à la demande.");
  return collect(s, findItem(s.exchanges, t.exchangeId, "Change"), t, value, ctx);
}

function cashReceive(s, p, ctx) {
  const t = findItem(s.transits, p.id, "Remise");
  check(t.status === "pending", "Remise déjà traitée.", 409);
  check(
    t.direction === "out"
      ? ctx.role === "employee" && t.employeeId === ctx.memberId
      : ctx.role === "manager",
    "Seul le destinataire peut réceptionner cette remise.",
    403,
  );
  const counted = amount(p.counted, "Montant compté", true);
  Object.assign(t, { counted, receivedAt: ctx.now, receiver: ctx.actorName });
  if (counted === t.amount) {
    moveCash(s, ctx, t.direction === "out" ? t.employeeId : "main", counted, "Réception conforme", t.ref);
    t.status = "received";
  } else t.status = "blocked";
  return { ref: t.ref };
}

function cashResolve(s, p, ctx) {
  const t = findItem(s.transits, p.id, "Remise");
  check(t.status === "blocked", "Aucun écart en attente.", 409);
  check(
    ctx.role === "manager" || (ctx.role === "employee" && ctx.memberId === t.employeeId),
    "Cette remise ne relève pas de votre caisse.",
    403,
  );
  if (ctx.role === "employee") employee(s, ctx.memberId, t.direction === "out" ? "pay" : "collect");
  if (!t.resolution) {
    check(ctx.role === "manager", "Le gestionnaire doit proposer une régularisation.", 403);
    check(["complete", "rectify", "cancel"].includes(p.operation), "Régularisation invalide.");
    if (p.operation === "cancel") check(p.returned === true, "Confirmez le retour physique des fonds.");
    if (p.operation === "rectify") {
      check(t.counted < t.amount, "Restituez et vérifiez l’excédent avant de clôturer.");
    }
    t.resolution = {
      operation: p.operation,
      reason: field(p.reason, "Motif", 300),
      at: ctx.now,
      actor: ctx.actorName,
      userId: ctx.userId,
    };
  } else {
    const decision = t.resolution;
    check(
      ctx.role === "employee" && decision.userId !== ctx.userId,
      "La contrepartie doit aussi confirmer.",
      403,
    );
    check(
      p.operation === decision.operation && p.accept === true,
      "Relisez la proposition avant de confirmer.",
    );
    const cancelled = p.operation === "cancel";
    if (cancelled) check(p.returned === true, "Confirmez le retour physique des fonds.");
    const value = cancelled ? 0 : p.operation === "rectify" ? t.counted : t.amount;
    const outgoing = t.direction === "out";
    if (value) moveCash(s, ctx, outgoing ? t.employeeId : "main", value, "Remise régularisée", t.ref);
    if (value < t.amount) {
      if (outgoing)
        moveCash(s, ctx, "main", t.amount - value, "Restitution à la caisse principale", t.ref);
      else {
        // A shortage never reinstates the partner's debt. The balance stays
        // in transit, still attributable to the internal collector.
        const next = {
          ...stamp(ctx, "TR"),
          employeeId: t.employeeId,
          direction: "in",
          amount: t.amount - value,
          status: "pending",
          sourceRef: t.ref,
          exchangeId: t.exchangeId,
        };
        s.transits.push(next);
        decision.remainderRef = next.ref;
      }
    }
    Object.assign(decision, { confirmedAt: ctx.now, confirmedBy: ctx.actorName, value });
    t.status = cancelled ? "cancelled" : "received";
  }
  return { ref: t.ref };
}

function costCorrect(s, p, ctx) {
  const cost = rate(p.cost);
  const reason = field(p.reason, "Motif", 300);
  const entry = { ...stamp(ctx, "RG"), reason, cost, before: s.cost, delta: 0 };
  if (p.paymentId) {
    const payment = findItem(s.payments, p.paymentId, "Versement");
    const last = s.adjustments.findLast((a) => a.paymentId === payment.id);
    const before = last?.cost ?? payment.cost;
    const margin = Math.round(payment.amount * (payment.rate - cost));
    check(Number.isSafeInteger(margin), "Montant hors limites.");
    Object.assign(entry, {
      paymentId: payment.id,
      source: payment.ref,
      sourceAt: payment.at,
      before,
      margin,
      delta: margin - (last?.margin ?? payment.margin),
    });
  } else {
    s.cost = cost;
    s.estimated = false;
  }
  check(entry.before !== cost, "Le coût est déjà à cette valeur.", 409);
  s.adjustments.push(entry);
  return { ref: entry.ref };
}

export const cashActions = {
  cashDeposit,
  cashSend,
  cashPickup,
  cashCollect,
  cashReceive,
  cashResolve,
  costCorrect,
};
