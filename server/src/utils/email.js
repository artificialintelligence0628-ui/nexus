import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

export async function sendEmail({ to, subject, html }) {
  if (!resend) {
    console.warn("[email] RESEND_API_KEY not set — skipping send. Would have sent:", { to, subject });
    return;
  }
  await resend.emails.send({
    from: process.env.RESEND_FROM_EMAIL || "Nexus <no-reply@nexus.dev>",
    to,
    subject,
    html,
  });
}

export function welcomeEmailHtml(businessName) {
  return `<p>Hi ${businessName},</p><p>Your Nexus account has been created and is pending review. We'll notify you once it's approved for live payments.</p>`;
}

export function passwordResetEmailHtml(resetUrl) {
  return `<p>Someone requested a password reset for your Nexus account.</p>
<p><a href="${resetUrl}">Click here to set a new password</a>. This link expires in 30 minutes.</p>
<p>If you didn't request this, you can safely ignore this email — your password won't be changed.</p>`;
}

export function verifyEmailHtml(verifyUrl) {
  return `<p>Please confirm your email address for your Nexus account.</p>
<p><a href="${verifyUrl}">Click here to verify your email</a>. This link expires in 24 hours.</p>`;
}
