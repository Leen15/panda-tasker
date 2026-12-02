// A socket error can occur after SMTP accepted DATA. Only demonstrable rejections
// or failures before message submission are safe to retry automatically.
export function deliveryFailureState(error: unknown): 'failed' | 'uncertain' {
  if (!error || typeof error !== 'object') return 'uncertain';
  const smtp = error as {
    code?: string;
    originalCode?: string;
    command?: string;
    responseCode?: number;
    timeoutType?: string;
  };
  if (typeof smtp.responseCode === 'number' && smtp.responseCode >= 400) return 'failed';
  const beforeConnect = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'];
  if (beforeConnect.includes(smtp.originalCode ?? smtp.code ?? '')) return 'failed';
  if (smtp.code === 'EAUTH' || smtp.code === 'EDNS') return 'failed';
  if (['CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT'].includes(smtp.timeoutType ?? ''))
    return 'failed';
  if (/^(AUTH|EHLO|HELO|STARTTLS|MAIL FROM|RCPT TO)( |$)/.test(smtp.command ?? '')) return 'failed';
  return 'uncertain';
}
