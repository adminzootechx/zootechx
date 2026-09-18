/**
 * Which server to talk to, worked out from whatever someone types when asked
 * for their email provider.
 *
 * Separate from setup-email.ts because that file asks for a password and so
 * needs a terminal, and this is the part worth testing. It is also the part
 * that has been wrong twice: an email address typed here was first accepted as
 * a hostname, because it contains a dot.
 */

/** Host and port for the providers people actually pick, so nobody guesses. */
const KNOWN: Record<string, { host: string; port: number; note: string }> = {
  gmail: {
    host: 'smtp.gmail.com',
    port: 587,
    note: 'Needs 2-Step Verification on, then an App Password — your ordinary\n' +
      '  Google password will not authenticate. The From address must be the\n' +
      '  same Gmail account; Gmail rewrites anything else.',
  },
  resend: {
    host: 'smtp.resend.com',
    port: 587,
    note: 'User is the literal word `resend`; the password is your API key.\n' +
      '  Sending from your own domain needs that domain verified first.',
  },
  brevo: {
    host: 'smtp-relay.brevo.com',
    port: 587,
    note: 'User is the login shown on the SMTP & API page, not your account email.',
  },
  outlook: {
    host: 'smtp-mail.outlook.com',
    port: 587,
    note: 'Personal accounts need an App Password, and many tenants disable SMTP\n' +
      '  entirely — if it refuses, your administrator has turned it off.',
  },
  zoho: {
    host: 'smtp.zoho.com',
    port: 587,
    note: 'Needs an App Password from Security → App Passwords.',
  },
};

/**
 * What someone types when asked for their provider is often their own address,
 * which is a reasonable answer to the question. Map the mailbox domain to the
 * server rather than trying to resolve the address as a hostname.
 */
const DOMAIN_PROVIDERS: Record<string, string> = {
  'gmail.com': 'gmail',
  'googlemail.com': 'gmail',
  'outlook.com': 'outlook',
  'hotmail.com': 'outlook',
  'live.com': 'outlook',
  'zoho.com': 'zoho',
  'zohomail.com': 'zoho',
};


export const PROVIDER_NAMES = Object.keys(KNOWN);

export interface MailTarget {
  host: string;
  port: number;
  note?: string;
  /** Prefilled when the answer was an address, which is usually the username. */
  defaultUser: string;
}

export function resolveTarget(answer: string): MailTarget | { error: string } {
  const trimmed = answer.trim();
  if (!trimmed) return { error: 'Nothing entered.' };

  let choice = trimmed.toLowerCase();
  let defaultUser = '';

  if (choice.includes('@')) {
    defaultUser = trimmed;
    const domain = choice.split('@')[1] ?? '';
    const mapped = DOMAIN_PROVIDERS[domain];
    if (!mapped) {
      return {
        error:
          `${domain || 'that address'} is not a mailbox provider I know the ` +
          'server for. If it is your own domain, the mail is hosted somewhere — ' +
          `name that provider (${Object.keys(KNOWN).join(', ')}) or give its ` +
          'SMTP hostname.',
      };
    }
    choice = mapped;
  }

  const known = KNOWN[choice];
  const host = known ? known.host : choice;

  if (!host.includes('.') || host.includes('@') || /\s/.test(host)) {
    return {
      error:
        `"${host}" is not a hostname. Expected a provider name ` +
        `(${Object.keys(KNOWN).join(', ')}), an email address, or a server ` +
        'like smtp.example.com.',
    };
  }

  return { host, port: known?.port ?? 587, note: known?.note, defaultUser };
}
