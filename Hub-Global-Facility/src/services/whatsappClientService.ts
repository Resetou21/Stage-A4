import { BREVO_BRIDGE_URL } from './brevoCampaignService';
import { bridgeFetch } from './bridgeFetch';
import {
  WhatsAppClientError,
  WhatsAppRecipientStatus,
  WhatsAppSendResult,
  WhatsAppSendType,
  normalizePhoneForWhatsAppClient,
} from './whatsappUtils';

export * from './whatsappUtils';

/**
 * Interroge GET /whatsapp/status?phone=... sur Bridge-Monday-Brevo
 * (authentifié via le JWT sessionToken Monday injecté par bridgeFetch — zéro secret côté navigateur).
 */
export async function fetchWhatsAppRecipientStatus(
  rawPhone: string
): Promise<WhatsAppRecipientStatus> {
  const normalized = normalizePhoneForWhatsAppClient(rawPhone);
  const url = `${BREVO_BRIDGE_URL}/whatsapp/status?phone=${encodeURIComponent(normalized || rawPhone.trim())}`;
  const res = await bridgeFetch(url, { method: 'GET' });
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new WhatsAppClientError({
      message: data?.error || `Erreur vérification statut WhatsApp (HTTP ${res.status})`,
      statusCode: res.status,
      errorCode: data?.errorCode,
      metaErrorCode: data?.metaErrorCode ?? null,
    });
  }

  return data as WhatsAppRecipientStatus;
}

/**
 * Envoie un message WhatsApp réel (texte libre si fenêtre 24h ouverte, ou modèle d'amorce)
 * via POST /whatsapp/send sur Bridge-Monday-Brevo.
 */
export async function sendWhatsAppViaBridge(payload: {
  to: string;
  type: WhatsAppSendType;
  text?: string;
  templateName?: string;
  languageCode?: string;
  bodyParams?: string[];
  boardId?: string;
  itemId?: string;
}): Promise<WhatsAppSendResult> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/whatsapp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new WhatsAppClientError({
      message: data?.error || `Échec de l’envoi WhatsApp (HTTP ${res.status})`,
      statusCode: res.status,
      errorCode: data?.errorCode,
      metaErrorCode: data?.metaErrorCode ?? null,
    });
  }

  return data as WhatsAppSendResult;
}
