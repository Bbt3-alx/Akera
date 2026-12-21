import { lockOperation } from "../utils/companyOperation.js";
import Company from "../models/Company.js";
import CompanyInvitation from "../models/CompanyInvitation.js";
import CompanyMembership from "../models/CompanyMembership.js";
import User from "../models/User.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { employeeReference, partnerReference } from "../utils/partnerReference.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { ACCOUNTS } from "../constants/accounts.js";
import { writeJournalEntries } from "./ledger.service.js";
import { sendCompanyInvitationEmail } from "../mail/mails.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VALID_INVITATION_ROLES = new Set(["partner", "employee"]);
const VALID_INVITATION_STATUSES = new Set([
  "pending",
  "accepted",
  "rejected",
  "expired",
  "revoked",
]);
const VALID_CURRENCIES = new Set(["FCFA", "GNF"]);

export async function createCompanyInvitation({
  companyId,
  managerId,
  managerRole,
  payload = {},
}) {
  assertManagerRole(managerRole);

  const email = normalizeEmail(payload.email);
  validateEmail(email);
  validateInvitationRole(payload.role);
  validatePartnerCurrency(payload.role, payload.currency);
  const startingBalance = normalizeStartingBalance(payload.startingBalance);
  const { commandId } = payload;
  if (commandId !== undefined && (typeof commandId !== "string" ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(commandId))) {
    throw new ApiError(400, "Référence de commande incorrecte.", "INVALID_COMMAND");
  }

  const result = await runTransaction(async (session) => {
    await lockOperation(companyId, session);
    const company = await Company.findById(companyId).session(session);

    if (!company) {
      throw new ApiError(404, "Company not found", "COMPANY_NOT_FOUND");
    }

    const currency =
      payload.role === "partner" ? payload.currency : company.baseCurrency;
    const normalizedStartingBalance =
      payload.role === "partner" ? startingBalance : 0;

    if (commandId) {
      const previous = await CompanyInvitation.findOne({
        company: companyId, invitedBy: managerId, commandId,
      }).session(session);
      if (previous) {
        if (previous.email !== email || previous.role !== payload.role ||
            previous.currency !== currency || previous.startingBalance !== normalizedStartingBalance) {
          throw new ApiError(409, "Cette référence a déjà servi.", "INVITATION_COMMAND_CONFLICT");
        }
        if (previous.status !== "pending") {
          throw new ApiError(409, "L’invitation a déjà été traitée.", "INVITATION_ALREADY_PROCESSED");
        }
        return { invitation: previous, replay: true };
      }
    }
    const existingUser = await User.findOne({ email }).session(session);

    if (existingUser) {
      const existingMembership = await CompanyMembership.findOne({
        user: existingUser._id,
        company: companyId,
      }).session(session);

      if (existingMembership) {
        throw new ApiError(
          409,
          "User is already a member of this company",
          "MEMBERSHIP_ALREADY_EXISTS",
        );
      }
    }

    const duplicateInvitation = await CompanyInvitation.findOne({
      email,
      company: companyId,
      status: "pending",
    }).session(session);

    if (duplicateInvitation) {
      throw new ApiError(
        409,
        "A pending invitation already exists for this email",
        "INVITATION_ALREADY_PENDING",
      );
    }

    const [invitation] = await CompanyInvitation.create(
      [
        {
          email,
          company: companyId,
          role: payload.role,
          currency,
          startingBalance: normalizedStartingBalance,
          ...(commandId && { commandId }),
          invitedBy: managerId,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        },
      ],
      { session },
    );

    return { invitation, company };
  });

  if (result.replay) return result.invitation;

  const invitationUrl = `${process.env.CLIENT_URL || "http://localhost:5173"}/invitations/${result.invitation.token}`;
  try {
    const submission = await sendCompanyInvitationEmail({
      email,
      companyName: result.company.name,
      invitationCode: result.invitation.invitationCode,
      invitationUrl,
    });
    result.invitation.deliveryStatus = submission ?? "unknown";
  } catch {
    // The provider exception can contain the message, address and secret.
    result.invitation.deliveryStatus = "failed";
  }

  try {
    // The invitation is already committed. Save only the modified path so
    // a simultaneous acceptance or revocation cannot be reverted here.
    await result.invitation.save();
  } catch {
    console.warn("Company invitation delivery status unavailable");
    result.invitation.deliveryStatus = "unknown";
  }

  return result.invitation;
}

export async function listCompanyInvitations({
  companyId,
  managerRole,
  status,
}) {
  assertManagerRole(managerRole);
  validateStatusFilter(status);

  const filter = {
    company: companyId,
    ...(status && { status }),
  };

  const invitations = await CompanyInvitation.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .populate({
      path: "membership",
      match: { company: companyId },
      select: "status company role user invitedBy",
      skipInvalidIds: true,
      populate: { path: "user", select: "firstName lastName email", skipInvalidIds: true },
    })
    .populate("company", "name code baseCurrency")
    .populate("invitedBy", "firstName lastName name email")
    .lean();

  verifyAcceptedLinks(invitations, companyId);
  return invitations;
}

// This list is complete for the selected company (including when filtered to
// accepted). Never resolve a duplicate by accepting the first matching row.
function verifyAcceptedLinks(invitations, companyId) {
  const links = new Map();
  for (const invitation of invitations) {
    const member = invitation.membership;
    invitation.membership = undefined;
    if (invitation.status !== "accepted" || !member?._id) continue;
    const reference = member.role === "partner"
      ? partnerReference(member._id)
      : employeeReference(member._id);
    if (links.has(reference)) {
      links.get(reference).membership = undefined;
      continue;
    }
    links.set(reference, invitation);
    if (!matchesAcceptance(invitation, member, companyId)) continue;

    const { firstName, lastName } = member.user;
    invitation.membership = {
      reference,
      name: [firstName, lastName].filter(Boolean).join(" "),
      role: member.role,
      status: member.status,
    };
  }
}

// Follow only the stored membership and its user. Email is an integrity
// check, never a lookup key or a fallback for a missing link.
function matchesAcceptance(invitation, member, companyId) {
  const email = normalizeEmail(member.user?.email);
  return (
    invitation.acceptedAt instanceof Date &&
    member.user?._id &&
    email &&
    email === normalizeEmail(invitation.email) &&
    String(member.company) === String(companyId) &&
    String(invitation.company?._id) === String(companyId) &&
    member.invitedBy &&
    String(member.invitedBy) === String(invitation.invitedBy?._id) &&
    VALID_INVITATION_ROLES.has(member.role) &&
    member.role === invitation.role &&
    ["active", "suspended", "left"].includes(member.status)
  );
}

export async function listMyInvitations({ email }) {
  const normalizedEmail = normalizeEmail(email);
  validateEmail(normalizedEmail);

  return CompanyInvitation.find({
    email: normalizedEmail,
    status: "pending",
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .populate("company", "name code baseCurrency")
    .populate("invitedBy", "firstName lastName name email")
    .lean();
}

export async function resolveCompanyInvitation({
  credential,
  userEmail,
}) {
  const email = normalizeEmail(userEmail);
  validateEmail(email);

  const normalizedCredential =
    typeof credential === "string" ? credential.trim() : "";

  if (!normalizedCredential) {
    throw new ApiError(
      422,
      "Invitation code or link is required",
      "INVITATION_CREDENTIAL_REQUIRED",
    );
  }

  const isLongToken = /^[a-fA-F0-9]{64}$/.test(normalizedCredential);
  const credentialFilter = isLongToken
    ? { token: normalizedCredential }
    : {
        invitationCode: normalizedCredential
          .replace(/[\s-]/g, "")
          .toUpperCase(),
      };

  const invitation = await CompanyInvitation.findOne({
    email,
    ...credentialFilter,
    status: "pending",
    expiresAt: { $gt: new Date() },
  })
    .populate("company", "name code baseCurrency")
    .populate("invitedBy", "firstName lastName name email")
    .lean();

  if (!invitation) {
    throw new ApiError(
      404,
      "Invitation not found",
      "INVITATION_NOT_FOUND",
    );
  }

  return invitation;
}

export async function acceptCompanyInvitation({
  invitationId,
  userId,
  userEmail,
}) {
  const email = normalizeEmail(userEmail);
  validateEmail(email);

  return runTransaction(async (session) => {
    const invitation = await CompanyInvitation.findOne({
      _id: invitationId,
      email,
      status: "pending",
      expiresAt: { $gt: new Date() },
    }).session(session);

    if (!invitation) {
      throw new ApiError(
        404,
        "Invitation not found",
        "INVITATION_NOT_FOUND",
      );
    }

    await lockOperation(invitation.company, session);
    const existingMembership = await CompanyMembership.findOne({
      user: userId,
      company: invitation.company,
    }).session(session);

    if (existingMembership) {
      throw new ApiError(
        409,
        "User is already a member of this company",
        "MEMBERSHIP_ALREADY_EXISTS",
      );
    }

    const [membership] = await CompanyMembership.create(
      [
        {
          user: userId,
          company: invitation.company,
          role: invitation.role,
          status: "active",
          currency: invitation.currency,
          balance: invitation.startingBalance || 0,
          invitedBy: invitation.invitedBy,
          permissions: [],
        },
      ],
      { session },
    );

    if (membership.role === "partner" && membership.balance > 0) {
      // An opening balance is not a cash deposit.
      await writeJournalEntries({
        companyId: invitation.company,
        invitationId: invitation._id,
        userId,
        session,
        entries: [
          {
            accountCode: ACCOUNTS.OPENING_BALANCE,
            currency: membership.currency,
            debit: membership.balance,
            credit: 0,
          },
          {
            accountCode: ACCOUNTS.PARTNER_BALANCE,
            membership: membership._id,
            currency: membership.currency,
            debit: 0,
            credit: membership.balance,
          },
        ],
      });
    }

    invitation.status = "accepted";
    invitation.membership = membership._id;
    invitation.acceptedAt = new Date();
    await invitation.save({ session });

    return { invitation, membership };
  });
}

export async function rejectCompanyInvitation({
  invitationId,
  userEmail,
}) {
  const email = normalizeEmail(userEmail);
  validateEmail(email);

  return runTransaction(async (session) => {
    const invitation = await CompanyInvitation.findOne({
      _id: invitationId,
      email,
      status: "pending",
    }).session(session);

    if (!invitation) {
      throw new ApiError(
        404,
        "Invitation not found",
        "INVITATION_NOT_FOUND",
      );
    }

    await lockOperation(invitation.company, session);
    invitation.status = "rejected";
    invitation.rejectedAt = new Date();
    await invitation.save({ session });

    return invitation;
  });
}

export async function revokeCompanyInvitation({
  invitationId,
  companyId,
  managerId,
  managerRole,
}) {
  assertManagerRole(managerRole);

  return runTransaction(async (session) => {
    const invitation = await CompanyInvitation.findOne({
      _id: invitationId,
      company: companyId,
      status: "pending",
    }).session(session);

    if (!invitation) {
      throw new ApiError(
        404,
        "Invitation not found",
        "INVITATION_NOT_FOUND",
      );
    }

    await lockOperation(invitation.company, session);
    invitation.status = "revoked";
    invitation.revokedAt = new Date();
    invitation.revokedBy = managerId;
    await invitation.save({ session });

    return invitation;
  });
}

function assertManagerRole(role) {
  if (role !== "manager") {
    throw new ApiError(
      403,
      "Only managers can manage invitations",
      "INVITATION_MANAGER_REQUIRED",
    );
  }
}

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : undefined;
}

function validateEmail(email) {
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
    throw new ApiError(
      422,
      "A valid email is required",
      "INVALID_INVITATION_EMAIL",
    );
  }
}

function validateInvitationRole(role) {
  if (!VALID_INVITATION_ROLES.has(role)) {
    throw new ApiError(
      400,
      "Invitation role must be partner or employee",
      "INVALID_INVITATION_ROLE",
    );
  }
}

function validatePartnerCurrency(role, currency) {
  if (role === "partner" && !VALID_CURRENCIES.has(currency)) {
    throw new ApiError(
      400,
      "Partner invitation currency must be FCFA or GNF",
      "INVALID_INVITATION_CURRENCY",
    );
  }
}

function normalizeStartingBalance(startingBalance) {
  if (startingBalance === undefined || startingBalance === null) {
    return 0;
  }

  const parsedBalance = Number(startingBalance);

  if (!Number.isFinite(parsedBalance) || parsedBalance < 0) {
    throw new ApiError(
      400,
      "Starting balance must be greater than or equal to 0",
      "INVALID_STARTING_BALANCE",
    );
  }

  return parsedBalance;
}

function validateStatusFilter(status) {
  if (status && !VALID_INVITATION_STATUSES.has(status)) {
    throw new ApiError(
      400,
      "Invalid invitation status",
      "INVALID_INVITATION_STATUS",
    );
  }
}
