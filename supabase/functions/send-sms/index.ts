
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { normalizeIndianE164Phone } from "./phoneValidation.js";

const jsonResponse = (body: object, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  const apiKey = Deno.env.get("TWOFACTOR_API_KEY");
  const templateName = Deno.env.get("TWOFACTOR_TEMPLATE_NAME");

  if (!hookSecret || !apiKey || !templateName) {
    console.error("SMS function configuration is incomplete");
    return jsonResponse({ error: "SMS service not configured" }, 500);
  }

  let verifiedEvent: unknown;
  try {
    const rawBody = await req.text();
    const secret = hookSecret.replace(/^v1,whsec_/, "");
    const webhook = new Webhook(secret);
    verifiedEvent = webhook.verify(
      rawBody,
      Object.fromEntries(req.headers),
    );
  } catch {
    return jsonResponse({ error: "Invalid hook signature" }, 401);
  }

  if (
    typeof verifiedEvent !== "object" ||
    verifiedEvent === null ||
    Array.isArray(verifiedEvent)
  ) {
    console.warn("SMS hook validation failed", { reason: "invalid_payload_root" });
    return jsonResponse({ error: "Invalid hook payload" }, 400);
  }
  const event = verifiedEvent as {
    user?: { phone?: unknown };
    sms?: { otp?: unknown };
  };
  const phone = event.user?.phone;
  const otp = event.sms?.otp;

  if (typeof phone !== "string") {
    console.warn("SMS hook validation failed", { reason: "invalid_phone_type" });
    return jsonResponse({ error: "Invalid phone or OTP" }, 400);
  }
  const normalizedPhone = normalizeIndianE164Phone(phone);
  if (!normalizedPhone) {
    console.warn("SMS hook validation failed", {
      reason: "invalid_phone_format",
      phoneLength: phone.length,
      startsWithPlus: phone.startsWith("+"),
      matchesExpectedFormat: false,
    });
    return jsonResponse({ error: "Invalid phone or OTP" }, 400);
  }
  if (typeof otp !== "string") {
    console.warn("SMS hook validation failed", { reason: "invalid_otp_type" });
    return jsonResponse({ error: "Invalid phone or OTP" }, 400);
  }
  if (!/^\d{4,6}$/.test(otp)) {
    console.warn("SMS hook validation failed", { reason: "invalid_otp_format" });
    return jsonResponse({ error: "Invalid phone or OTP" }, 400);
  }

  try {
    const endpoint = [
      "https://2factor.in/API/V1",
      encodeURIComponent(apiKey),
      "SMS",
      encodeURIComponent(normalizedPhone),
      encodeURIComponent(otp),
      encodeURIComponent(templateName),
    ].join("/");

    const response = await fetch(endpoint, {
      method: "GET",
      signal: AbortSignal.timeout(10000),
    });

    const result = await response.json().catch(() => ({}));
    const status = String(result.Status ?? "").toLowerCase();

    if (!response.ok || status !== "success") {
      console.error("2Factor rejected the SMS request", {
        httpStatus: response.status,
      });
      return jsonResponse({ error: "SMS delivery failed" }, 502);
    }

    return jsonResponse({});
  } catch {
    console.error("2Factor request failed or timed out");
    return jsonResponse({ error: "SMS provider unavailable" }, 502);
  }
});
