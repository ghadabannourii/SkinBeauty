/**
 * Pont optionnel vers le checkout Stripe.
 *
 * Le montant n'est jamais calculé ici : seul un code de plan est envoyé au
 * serveur, qui renvoie l'URL de paiement. Aucune activation locale n'est
 * effectuée : Premium reste déterminé par le backend après webhook signé.
 */

import type { BillingCheckout } from "@/lib/api";
import { getAccessToken } from "@/lib/keycloak";

export interface StripeCheckoutResponse extends BillingCheckout {
  checkoutUrl: string;
}

export type CheckoutResult = BillingCheckout | StripeCheckoutResponse;

export function isStripeCheckout(
  result: CheckoutResult | null | undefined,
): result is StripeCheckoutResponse {
  const url = (result as StripeCheckoutResponse | null | undefined)?.checkoutUrl;
  return typeof url === "string" && url.trim().length > 0;
}

/**
 * Redirige vers l'URL fournie par le serveur si la réponse est Stripe.
 * Renvoie false pour la réponse sandbox (aucune redirection, aucun état local).
 */
export function redirectToProvider(result: CheckoutResult): boolean {
  if (!isStripeCheckout(result)) return false;
  window.location.assign(result.checkoutUrl);
  return true;
}

/** Demande au backend de créer une session Stripe, puis redirige vers elle. */
export async function stripeCheckout(planCode: string): Promise<StripeCheckoutResponse> {
  const base = import.meta.env.VITE_PROFIL_API_URL ?? "";
  const token = await getAccessToken();
  const response = await fetch(`${base}/api/v1/billing/checkout/stripe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ planCode }),
  });

  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status}: ${text}`);

  const result = text ? (JSON.parse(text) as CheckoutResult) : null;
  if (!isStripeCheckout(result)) {
    throw new Error("Réponse Stripe invalide : URL de paiement absente.");
  }
  return result;
}
