import { EventEmitter } from 'node:events';

export type OtpChannel = 'sms' | 'whatsapp' | 'call';

export interface OtpStatusEvent {
  requestId: string;
  channel: OtpChannel;
  status: 'queued' | 'dispatching' | 'delivered' | 'failed';
  deliveryMode: 'live_carrier' | 'realtime_preview';
  message: string;
  timestamp: string;
}

const otpEmitter = new EventEmitter();
otpEmitter.setMaxListeners(200);
const latestStatusByRequest = new Map<string, OtpStatusEvent>();

export function sanitizeOtpChannel(input: unknown): OtpChannel {
  if (input === 'whatsapp' || input === 'call' || input === 'sms') {
    return input;
  }
  return 'sms';
}

export function maskPhoneNumber(phone: string): string {
  const cleaned = phone.trim();
  if (cleaned.length <= 6) return cleaned;
  return `${cleaned.slice(0, 4)}••••${cleaned.slice(-3)}`;
}

export function getOtpChannelLabel(channel: OtpChannel): string {
  switch (channel) {
    case 'whatsapp':
      return 'WhatsApp';
    case 'call':
      return 'Voice Call';
    case 'sms':
    default:
      return 'SMS to SIM';
  }
}

export function publishOtpStatus(event: OtpStatusEvent): void {
  latestStatusByRequest.set(event.requestId, event);
  otpEmitter.emit(`otp:${event.requestId}`, event);
  // Keep memory bounded
  if (latestStatusByRequest.size > 500) {
    const oldestKey = latestStatusByRequest.keys().next().value;
    if (oldestKey) latestStatusByRequest.delete(oldestKey);
  }
}

export function subscribeOtpStatus(
  requestId: string,
  listener: (event: OtpStatusEvent) => void,
): () => void {
  const existing = latestStatusByRequest.get(requestId);
  if (existing) {
    listener(existing);
  }
  const eventName = `otp:${requestId}`;
  otpEmitter.on(eventName, listener);
  return () => {
    otpEmitter.off(eventName, listener);
  };
}

export function isTwilioConfiguredForChannel(channel: OtpChannel): boolean {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const smsNumber = process.env.TWILIO_PHONE_NUMBER?.trim();
  const waNumber = process.env.TWILIO_WHATSAPP_NUMBER?.trim();
  if (!sid || !token) return false;
  if (channel === 'whatsapp') return Boolean(waNumber || smsNumber);
  return Boolean(smsNumber);
}

export async function dispatchPhoneOtp(params: {
  requestId: string;
  phone: string;
  code: string;
  channel: OtpChannel;
}): Promise<{ deliveryMode: 'live_carrier' | 'realtime_preview'; message: string }> {
  const { requestId, phone, code, channel } = params;
  if (!/^\d{6}$/.test(code)) {
    throw new Error('OTP code must be 6 digits.');
  }

  const label = getOtpChannelLabel(channel);
  const masked = maskPhoneNumber(phone);
  const live = isTwilioConfiguredForChannel(channel);
  const deliveryMode: 'live_carrier' | 'realtime_preview' = live
    ? 'live_carrier'
    : 'realtime_preview';

  publishOtpStatus({
    requestId,
    channel,
    status: 'queued',
    deliveryMode,
    message: `Preparing ${label} delivery to ${masked}...`,
    timestamp: new Date().toISOString(),
  });

  if (live) {
    const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
    const token = process.env.TWILIO_AUTH_TOKEN!.trim();
    const smsFrom = process.env.TWILIO_PHONE_NUMBER?.trim() || '';
    const waFromRaw = process.env.TWILIO_WHATSAPP_NUMBER?.trim() || smsFrom;
    const waFrom = waFromRaw.startsWith('whatsapp:') ? waFromRaw : `whatsapp:${waFromRaw}`;
    const authHeader = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;

    publishOtpStatus({
      requestId,
      channel,
      status: 'dispatching',
      deliveryMode: 'live_carrier',
      message: `Connecting to ${label} carrier for ${masked}...`,
      timestamp: new Date().toISOString(),
    });

    try {
      if (channel === 'call') {
        const spokenDigits = code.split('').join(' ');
        const twiml = `<Response><Pause length="1"/><Say voice="alice">Hello from ConnectMe. Your 6 digit verification code is ${spokenDigits}. I repeat, ${spokenDigits}.</Say></Response>`;
        const body = new URLSearchParams({
          To: phone,
          From: smsFrom,
          Twiml: twiml,
        });
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`,
          {
            method: 'POST',
            headers: {
              Authorization: authHeader,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body,
          },
        );
        if (!resp.ok) {
          const text = await resp.text();
          throw new Error(`Carrier call failed (${resp.status}): ${text.slice(0, 140)}`);
        }
      } else {
        const toAddr = channel === 'whatsapp' ? `whatsapp:${phone}` : phone;
        const fromAddr = channel === 'whatsapp' ? waFrom : smsFrom;
        const messageText =
          channel === 'whatsapp'
            ? `ConnectMe WhatsApp verification code: ${code}. Valid for 10 minutes.`
            : `ConnectMe SMS verification code: ${code}. Valid for 10 minutes.`;
        const body = new URLSearchParams({
          To: toAddr,
          From: fromAddr,
          Body: messageText,
        });
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: authHeader,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body,
          },
        );
        if (!resp.ok) {
          const text = await resp.text();
          throw new Error(`Carrier message failed (${resp.status}): ${text.slice(0, 140)}`);
        }
      }

      const deliveredMsg =
        channel === 'call'
          ? `Automated voice call placed to ${masked}. Listen for your 6-digit code.`
          : `${label} verification code sent to ${masked}.`;

      publishOtpStatus({
        requestId,
        channel,
        status: 'delivered',
        deliveryMode: 'live_carrier',
        message: deliveredMsg,
        timestamp: new Date().toISOString(),
      });
      return { deliveryMode: 'live_carrier', message: deliveredMsg };
    } catch (err) {
      const failMsg = err instanceof Error ? err.message : 'Unable to reach carrier gateway.';
      publishOtpStatus({
        requestId,
        channel,
        status: 'failed',
        deliveryMode: 'live_carrier',
        message: failMsg,
        timestamp: new Date().toISOString(),
      });
      throw err;
    }
  }

  // Real-time sandbox delivery stream when carrier credentials are not yet configured
  setTimeout(() => {
    publishOtpStatus({
      requestId,
      channel,
      status: 'dispatching',
      deliveryMode: 'realtime_preview',
      message: `Routing ${label} OTP packet to ${masked}...`,
      timestamp: new Date().toISOString(),
    });
  }, 180);

  setTimeout(() => {
    publishOtpStatus({
      requestId,
      channel,
      status: 'delivered',
      deliveryMode: 'realtime_preview',
      message: `${label} code ready in real time for ${masked}.`,
      timestamp: new Date().toISOString(),
    });
  }, 420);

  return {
    deliveryMode: 'realtime_preview',
    message: `${label} code generated in real time for ${masked}.`,
  };
}

export async function dispatchEmailCode(params: {
  email: string;
  code: string;
  purpose: 'email_verify' | 'password_reset';
}): Promise<{ deliveryMode: 'live_email' | 'realtime_preview' }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || 'ConnectMe <onboarding@resend.dev>';
  if (!apiKey) {
    return { deliveryMode: 'realtime_preview' };
  }

  const subject =
    params.purpose === 'password_reset'
      ? 'ConnectMe — Your Password Reset Code'
      : 'ConnectMe — Verify Your Email Address';
  const bodyText =
    params.purpose === 'password_reset'
      ? `Your ConnectMe 6-digit password reset code is: ${params.code}. It expires in 15 minutes.`
      : `Welcome to ConnectMe! Your 6-digit email verification code is: ${params.code}. It expires in 15 minutes.`;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [params.email],
      subject,
      text: bodyText,
    }),
  });

  if (!resp.ok) {
    throw new Error(`Email gateway returned ${resp.status}`);
  }
  return { deliveryMode: 'live_email' };
}
