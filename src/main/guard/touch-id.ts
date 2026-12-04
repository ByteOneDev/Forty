import { systemPreferences } from 'electron';

/**
 * Asks Touch ID. True only when the Mac confirmed it is the user.
 * No Touch ID, a cancel or a failure all give false: the caller then asks for the password.
 * macOS shows: « Forty veut <reason>. »
 */
export async function touchIdVerify(reason: string): Promise<boolean> {
  if (process.platform !== 'darwin' || !systemPreferences.canPromptTouchID()) return false;
  try {
    await systemPreferences.promptTouchID(reason);
    return true;
  } catch {
    return false;
  }
}
