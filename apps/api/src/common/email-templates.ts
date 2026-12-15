/**
 * Transactional email templates. Table layout + inline styles so they render the same in Gmail, Outlook and Apple Mail;
 * no remote images (often blocked) and a plain-text part for every message.
 */
export interface Email { subject: string; text: string; html: string }

const BRAND = "#FFB547";
const INK = "#14161f";
const MUTED = "#5b6070";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

interface Layout {
  preheader: string;
  heading: string;
  paragraphs: string[]; // already-escaped HTML
  cta?: { label: string; url: string };
  footnote?: string; // already-escaped HTML
  origin: string;
}

function layout({ preheader, heading, paragraphs, cta, footnote, origin }: Layout) {
  const p = (html: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};">${html}</p>`;
  const button = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td style="border-radius:10px;background:${BRAND};">
        <a href="${esc(cta.url)}" target="_blank" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:${INK};text-decoration:none;border-radius:10px;">${esc(cta.label)}</a>
      </td></tr></table>
      <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:${MUTED};">Button not working? Copy this link into your browser:<br><a href="${esc(cta.url)}" style="color:${MUTED};word-break:break-all;">${esc(cta.url)}</a></p>`
    : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f2f3f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f2f3f7;padding:32px 12px;"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
    <tr><td style="padding:0 4px 20px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="width:32px;height:32px;border-radius:8px;background:${BRAND};text-align:center;font-size:18px;font-weight:800;color:${INK};line-height:32px;">&#9654;</td>
        <td style="padding-left:10px;font-size:20px;font-weight:800;color:${INK};letter-spacing:-0.3px;">Play<span style="color:#d48a12;">Nexus</span></td>
      </tr></table>
    </td></tr>
    <tr><td style="background:#ffffff;border-radius:16px;padding:36px 32px;border:1px solid #e4e6ee;">
      <h1 style="margin:0 0 20px;font-size:24px;line-height:1.3;color:${INK};">${esc(heading)}</h1>
      ${paragraphs.map(p).join("\n      ")}
      ${button}
      ${footnote ? `<p style="margin:0;font-size:13px;line-height:1.6;color:${MUTED};">${footnote}</p>` : ""}
    </td></tr>
    <tr><td style="padding:20px 8px;text-align:center;font-size:12px;line-height:1.6;color:${MUTED};">
      You're receiving this because of activity on your PlayNexus account.<br>
      <a href="${esc(origin)}" style="color:${MUTED};">PlayNexus</a> &middot; <a href="${esc(origin)}/help" style="color:${MUTED};">Help</a> &middot; <a href="${esc(origin)}/privacy" style="color:${MUTED};">Privacy</a>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

const footerText = (origin: string) => `\n\n—\nPlayNexus · ${origin}\nYou're receiving this because of activity on your PlayNexus account.`;

export function verifyEmail(username: string, link: string, origin: string): Email {
  return {
    subject: "Confirm your email for PlayNexus",
    text: `Hi ${username},\n\nWelcome to PlayNexus! Confirm your email address to finish setting up your account and unlock online play:\n\n${link}\n\nThis link expires in 48 hours. If you didn't create this account, you can ignore this email.${footerText(origin)}`,
    html: layout({
      origin,
      preheader: "Confirm your email to unlock online play.",
      heading: "Confirm your email",
      paragraphs: [`Hi ${esc(username)},`, "Welcome to PlayNexus! Confirm your email address to finish setting up your account and unlock online matches and tournaments."],
      cta: { label: "Confirm email address", url: link },
      footnote: "This link expires in 48 hours. If you didn't create this account, you can safely ignore this email.",
    }),
  };
}

export function welcome(username: string, origin: string): Email {
  return {
    subject: "You're all set on PlayNexus",
    text: `Hi ${username},\n\nYour email is confirmed and your account is ready. Jump into a game, challenge players online, or enter a tournament:\n\n${origin}/games${footerText(origin)}`,
    html: layout({
      origin,
      preheader: "Your account is ready. Let's play.",
      heading: "You're all set",
      paragraphs: [`Hi ${esc(username)},`, "Your email is confirmed and your account is ready. Jump into a game, challenge real players online, or enter a tournament."],
      cta: { label: "Browse games", url: `${origin}/games` },
    }),
  };
}

export function resetPassword(link: string, origin: string): Email {
  return {
    subject: "Reset your PlayNexus password",
    text: `Someone asked to reset the password for your PlayNexus account.\n\nChoose a new password here (valid for 1 hour):\n${link}\n\nIf this wasn't you, ignore this email – your password won't change.${footerText(origin)}`,
    html: layout({
      origin,
      preheader: "Use this link within 1 hour to choose a new password.",
      heading: "Reset your password",
      paragraphs: ["Someone asked to reset the password for your PlayNexus account. Use the button below to choose a new one."],
      cta: { label: "Choose a new password", url: link },
      footnote: "This link is valid for 1 hour and can be used once. If this wasn't you, ignore this email – your password won't change.",
    }),
  };
}

export function passwordChanged(username: string, origin: string): Email {
  return {
    subject: "Your PlayNexus password was changed",
    text: `Hi ${username},\n\nThe password for your PlayNexus account was just changed, and other devices were signed out.\n\nIf this wasn't you, reset your password straight away:\n${origin}/forgot-password${footerText(origin)}`,
    html: layout({
      origin,
      preheader: "If this wasn't you, reset your password now.",
      heading: "Your password was changed",
      paragraphs: [`Hi ${esc(username)},`, "The password for your PlayNexus account was just changed, and your other devices were signed out."],
      cta: { label: "This wasn't me – reset password", url: `${origin}/forgot-password` },
      footnote: "If you made this change, there's nothing else to do.",
    }),
  };
}
