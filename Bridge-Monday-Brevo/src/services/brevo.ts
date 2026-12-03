import { getSecret } from '../config/secrets';
import { logger } from '../utils/logger';

const BREVO_API_BASE = 'https://api.brevo.com/v3';

export interface SendBrevoTemplateEmailInput {
  toEmail: string;
  toName?: string;
  templateId: number;
  params: Record<string, string>;
  boardId: string;
  itemId: string;
}

export interface SendBrevoTemplateEmailResult {
  messageId: string;
}

/**
 * Envoie un e-mail via l'API Transactionnelle Brevo (POST /v3/smtp/email).
 * Ne crée/pousse JAMAIS le destinataire dans les contacts Brevo (respecte la limite des 500 contacts Starter).
 * Embarque systématiquement les tags ["board:<boardId>", "item:<itemId>"] pour le routage webhook sans BDD.
 */
export async function sendTransactionalTemplateEmail(
  input: SendBrevoTemplateEmailInput
): Promise<SendBrevoTemplateEmailResult> {
  const apiKey = getSecret('BREVO_API_KEY');

  const payload = {
    to: [
      {
        email: input.toEmail.trim(),
        ...(input.toName && input.toName.trim() ? { name: input.toName.trim() } : {}),
      },
    ],
    templateId: input.templateId,
    params: input.params,
    tags: [`board:${input.boardId}`, `item:${input.itemId}`],
  };

  const response = await fetch(`${BREVO_API_BASE}/smtp/email`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let errorDetail = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { code?: string; message?: string };
      if (errBody?.code || errBody?.message) {
        errorDetail = `${response.status} (${errBody.code || 'brevo_error'}): ${errBody.message || ''}`.trim();
      }
    } catch {
      // Ignore parse error
    }
    logger.error('Échec envoi transactionnel Brevo', {
      boardId: input.boardId,
      itemId: input.itemId,
      templateId: input.templateId,
      error: errorDetail,
    });
    throw new Error(`Brevo API error: ${errorDetail}`);
  }

  const data = (await response.json()) as { messageId?: string };
  return { messageId: data.messageId || '' };
}

export interface BrevoAccountStatus {
  ok: boolean;
  statusCode: number;
  plans: Array<{
    type: string;
    creditsType?: string;
    credits?: number;
  }>;
}

/**
 * Vérifie la connexion Brevo et retourne uniquement le statut et les quotas restants (zéro secret).
 */
export async function checkBrevoAccount(): Promise<BrevoAccountStatus> {
  const apiKey = getSecret('BREVO_API_KEY');

  const response = await fetch(`${BREVO_API_BASE}/account`, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
    },
  });

  if (!response.ok) {
    return { ok: false, statusCode: response.status, plans: [] };
  }

  const data = (await response.json()) as {
    plan?: Array<{ type?: string; creditsType?: string; credits?: number }>;
  };

  const plans = (data.plan || []).map((p) => ({
    type: String(p.type || 'unknown'),
    creditsType: p.creditsType ? String(p.creditsType) : undefined,
    credits: typeof p.credits === 'number' ? p.credits : undefined,
  }));

  return { ok: true, statusCode: response.status, plans };
}
