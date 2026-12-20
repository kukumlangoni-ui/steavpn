import type { Env } from './env';

export async function sendOtpEmail(
  env: Env,
  toEmail: string,
  otpCode: string,
): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.error('[resend] RESEND_API_KEY is not configured');
    return false;
  }
  const spacedCode = otpCode.split('').join(' ');
  const html = `
    <div style="background:#0A0A0C;padding:32px 16px;font-family:Arial,Helvetica,sans-serif">
      <div style="max-width:480px;margin:0 auto;background:#151518;border:1px solid #26262b;border-radius:16px;padding:32px 24px;color:#f5f5f5">
        <p style="margin:0 0 6px;font-size:14px;font-weight:bold;letter-spacing:0.08em;color:#f5f5f5">
          STEA<span style="color:#E88A1E">VPN</span>
        </p>
        <h2 style="margin:0 0 10px;font-size:22px;color:#ffffff">Your SteaVPN Login Code</h2>
        <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#a1a1aa">
          Use the code below to finish signing in. For your security, do not share this code with anyone.
        </p>
        <div style="margin:0 0 24px;padding:20px 12px;background:#0f0f12;border:1px solid #2c2c31;border-radius:12px;text-align:center">
          <span style="font-size:34px;font-weight:bold;letter-spacing:8px;color:#E88A1E;font-family:'Courier New',monospace">
            ${spacedCode}
          </span>
        </div>
        <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#a1a1aa">
          This code expires in <strong style="color:#ffffff">10 minutes</strong>.
        </p>
        <p style="margin:0;font-size:12px;line-height:1.6;color:#6b6b72">
          If you did not try to sign in, you can safely ignore this email and your password will remain unchanged.
        </p>
      </div>
    </div>
  `;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'SteaVPN <no-reply@steavpn.stea.africa>',
        to: [toEmail],
        subject: 'Your SteaVPN Login Code',
        html,
      }),
    });
    if (!response.ok) {
      console.error('[resend] otp send failed', response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[resend] otp send error', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ReminderEmailData {
  to: string;
  name?: string | null;
  planName?: string | null;
  dueDate?: string | null;
}

export async function sendReminderEmail(env: Env, data: ReminderEmailData): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.error('[resend] RESEND_API_KEY is not configured');
    return false;
  }
  const siteUrl = (env.SITE_URL || 'https://steavpn.stea.africa').replace(/\/+$/, '');
  const name = escapeHtml((data.name || '').trim() || 'there');
  const plan = escapeHtml((data.planName || '').trim() || 'STEA VPN subscription');
  const due = (data.dueDate || '').trim();
  const today = new Date().toISOString().slice(0, 10);
  const expired = Boolean(due) && due < today;
  const dueLine = due
    ? expired
      ? `expired on <strong style="color:#ffffff">${escapeHtml(due)}</strong>`
      : `is due on <strong style="color:#ffffff">${escapeHtml(due)}</strong>`
    : 'is due for renewal soon';
  const subject = expired
    ? 'Your STEA VPN subscription has expired'
    : due
      ? 'Your STEA VPN subscription renews soon'
      : 'Your STEA VPN subscription reminder';
  const html = `
    <div style="background:#0A0A0C;padding:32px 16px;font-family:Arial,Helvetica,sans-serif">
      <div style="max-width:480px;margin:0 auto;background:#151518;border:1px solid #26262b;border-radius:16px;padding:32px 24px;color:#f5f5f5">
        <p style="margin:0 0 6px;font-size:14px;font-weight:bold;letter-spacing:0.08em;color:#f5f5f5">
          STEA<span style="color:#E88A1E">VPN</span>
        </p>
        <h2 style="margin:0 0 10px;font-size:22px;color:#ffffff">${expired ? 'Your subscription has expired' : 'Renewal reminder'}</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#a1a1aa">Hi ${name},</p>
        <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#a1a1aa">
          ${
            due
              ? `Your VPN plan expires on <strong style="color:#ffffff">${escapeHtml(due)}</strong>. Please renew to avoid interruption.`
              : `This is a friendly reminder about your ${plan}. Please renew to avoid interruption.`
          }
        </p>
        <p style="margin:0 0 24px">
          <a href="${siteUrl}/pricing/" style="display:inline-block;background:#E88A1E;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">
            Renew your plan
          </a>
        </p>
        <p style="margin:0;font-size:12px;line-height:1.6;color:#6b6b72">
          If you have already renewed, you can safely ignore this email.
        </p>
      </div>
    </div>
  `;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'SteaVPN <no-reply@steavpn.stea.africa>',
        to: [data.to],
        subject,
        html,
      }),
    });
    if (!response.ok) {
      console.error('[resend] reminder send failed', response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[resend] reminder send error', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

export async function sendPasswordResetEmail(
  env: Env,
  to: string,
  resetUrl: string,
): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.error('[resend] RESEND_API_KEY is not configured');
    return false;
  }
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">
      <h2 style="margin:0 0 12px">Reset your SteaVPN password</h2>
      <p style="margin:0 0 20px;line-height:1.6;color:#444">
        We received a request to reset the password for your SteaVPN account.
        This link expires in 30 minutes. If you didn't request this, you can safely ignore this email.
      </p>
      <p style="margin:0 0 24px">
        <a href="${resetUrl}" style="display:inline-block;background:#E88A1E;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">
          Reset password
        </a>
      </p>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#888;word-break:break-all">
        Or open this link: ${resetUrl}
      </p>
    </div>
  `;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'SteaVPN <no-reply@steavpn.stea.africa>',
        to: [to],
        subject: 'Reset your SteaVPN password',
        html,
      }),
    });
    if (!response.ok) {
      console.error('[resend] send failed', response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[resend] send error', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}
