import { mailtrapClient, sender } from "./mailtrapConfig.js";
import {
  VERIFICATION_EMAIL_TEMPLATE,
  PASSWORD_RESET_SUCCESS_TEMPLATE,
  PASSWORD_RESET_REQUEST_TEMPLATE,
  COMPANY_INVITATION_TEMPLATE,
} from "./emailTemplates.js";
import {ApiError} from "../middlewares/errorHandler.js";

export const sendVerificationEmail = async (email, verificationToken) => {
  if (process.env.EMAIL_DELIVERY_MODE === "console") {
    console.log(`[DEV EMAIL] Verification code for ${email}: ${verificationToken}`);
    return;
  }

  const recipient = [{ email }];

  try {
    const response = await mailtrapClient.send({
      from: sender,
      to: recipient,
      subject: "Vérifiez votre adresse e-mail",
      html: VERIFICATION_EMAIL_TEMPLATE.replace(
        "{verificationCode}",
        verificationToken
      ),
      category: "Verification email",
    });

    console.log("Email sent successfully!", response);
  } catch (error) {
    console.log(`Error sending verification email: ${error}`);
    throw new ApiError(500, "Error sending verification email", "EMAIL_SEND_ERROR");
  }
};

export const sendWelcomeEmail = async (email, username) => {
  if (process.env.EMAIL_DELIVERY_MODE === "console") {
  console.log("DEV welcome message:", "Welcome to Akera, " + username + "! We're excited to have you on board.");
  return;
}

  const recipient = [{ email }];

  try {
    const response = await mailtrapClient.send({
      from: sender,
      to: recipient,
      template_uuid: "1c1bc0ce-98d0-4ad8-b865-49296a93f55a",
      template_variables: {
        name: username,
        company_info_name: "Akera",
        company_info_address: "Hamdallaye ACI 2000",
        company_info_city: "Bamako",
        company_info_zip_code: "91094",
        company_info_country: "Mali",
      },
    });

    console.log("Welcome email sent succesfully!", response);
  } catch (error) {
    console.log(`Error sending email: ${error}`);
    throw new Error(`Error sending email: ${error.message}`);
  }
};

export const sendResetPasswordEmail = async (email, resetUrl) => {
  if (process.env.EMAIL_DELIVERY_MODE === "console") {
    console.log(`[DEV EMAIL] Password reset link for ${email}: ${resetUrl}`);
    return;
  }

  const recipient = [{ email }];

  try {
    const response = await mailtrapClient.send({
      from: sender,
      to: recipient,
      subject: "Réinitialisez votre mot de passe",
      html: PASSWORD_RESET_REQUEST_TEMPLATE.replace("{resetURL}", resetUrl),
      category: "Reset password",
    });
    console.log("Reset pwd email sent successfully:", response);
  } catch (error) {
    console.log(`Error something went wrong: ${error}`);
    throw new ApiError(500, "Error sending password reset email", "EMAIL_SEND_ERROR");
  }
};

export const sendResetSuccessEmail = async (email) => {
  if (process.env.EMAIL_DELIVERY_MODE === "console") {
    console.log(`[DEV EMAIL] Password reset successful for ${email}`);
    return;
  }

  const recipient = [{ email }];

  try {
    const response = mailtrapClient.send({
      from: sender,
      to: recipient,
      subject: "Mot de passe réinitialisé",
      html: PASSWORD_RESET_SUCCESS_TEMPLATE,
      category: "Security Alert",
    });
    console.log("Password reset successfully:", response);
  } catch (error) {
    console.log(`Error sending password update confirmation email`);
    throw new ApiError(500, "Error sending password reset confirmation email", "EMAIL_SEND_ERROR");
  }
};

export const sendCompanyInvitationEmail = async ({
  email,
  companyName,
  invitationCode,
  invitationUrl,
}) => {
  if (process.env.EMAIL_DELIVERY_MODE === "console") {
    // The verified invitee can use their inbox without exposing a secret.
    return "not_sent";
  }

  const html = COMPANY_INVITATION_TEMPLATE
    .replace("{companyName}", companyName)
    .replace("{invitationCode}", invitationCode)
    .replace("{invitationUrl}", invitationUrl);

  await mailtrapClient.send({
    from: sender,
    to: [{ email }],
    subject: `Invitation à rejoindre ${companyName} sur Akera`,
    html,
    category: "Company invitation",
  });
  return "submitted";
};
