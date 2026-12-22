import { copyText } from './exports.js';

/**
 * Copy a pre-filled prompt and open a fresh Agnes Harness conversation via
 * AGH's native `/?new=1&prompt=...` draft route so the composer is always
 * cleanly prepared and pre-filled (never auto-sent, no DOM race conditions).
 */
export async function openChatWithPrompt(promptText) {
  const text = String(promptText ?? '').trim();
  const copied = text ? await copyText(text) : false;

  if (typeof window !== 'undefined' && window.location && text) {
    const safePrompt = text.length > 3500 ? `${text.slice(0, 3497)}...` : text;
    const params = new URLSearchParams({ new: '1', prompt: safePrompt });
    window.location.assign(`/?${params.toString()}`);
    return { opened: true, prefilled: true, copied };
  }

  const newChatBtn = document.querySelector('button#new[aria-keyshortcuts]');
  if (newChatBtn) {
    newChatBtn.click();
    return { opened: true, prefilled: false, copied };
  }

  return { opened: false, prefilled: false, copied };
}
