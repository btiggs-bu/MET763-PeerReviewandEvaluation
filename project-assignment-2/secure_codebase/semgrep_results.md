# Semgrep Results

- **Final scan:** Semgrep 1.187.0, `p/default`, 252 rules, 27 files scanned.
- **Final findings:** 0; **scan errors:** 0.
- **Initial scan finding (resolved):** `javascript.node-crypto.security.gcm-no-tag-length.gcm-no-tag-length` flagged AES-GCM decryption in `src/encryption.ts` for not specifying an expected tag length. The implementation now sets `authTagLength: 16` and rejects non-12-byte nonces and non-16-byte tags before decryption. The final scan reports no finding for this rule.
- **Initial parse warning (resolved):** the Dockerfile health-check continuation was not parsed fully by Semgrep. The health check is now a single instruction; the final scan parsed approximately 100% of lines.
