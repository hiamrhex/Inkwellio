/**
 * Client-safe password limits shared by the identity policy and browser forms.
 * Keeping the limits and minimum-length copy here is what stops the forms from
 * drifting from the reason the service returns.
 */

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_POLICY_MESSAGE = `Use at least ${PASSWORD_MIN_LENGTH} characters. Passphrases with spaces are welcome.`;
export const PASSWORD_HINT =
  "At least 10 characters — passphrases with spaces work well";
