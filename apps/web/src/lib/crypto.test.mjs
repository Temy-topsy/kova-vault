import assert from "node:assert/strict";
import {
  buildPaymentUrl,
  decryptDelivery,
  decryptInvoice,
  encryptDelivery,
  encryptInvoice,
  extractKeyFromHash,
  verifyCommitmentHash,
  verifyDeliveryHash,
} from "./crypto.ts";

async function runTests() {
  // 1. Full round-trip: encrypt -> build URL -> extract key -> verify commitment -> decrypt.
  const originalPayload = {
    title: "Q4 Product Design Sprint",
    description: "Design system tokens, checkout wireframes, and interactive prototypes.",
    clientLabel: "Acme Labs UK",
    createdAt: "2026-12-17T20:00:00.000Z",
  };

  const encrypted = await encryptInvoice(originalPayload);

  assert.equal(encrypted.metadataHashBytes.byteLength, 32, "metadataHashBytes must be 32 bytes");
  assert.equal(encrypted.metadataHashHex.length, 64, "metadataHashHex must be 64 hex chars");
  assert.ok(encrypted.blob.ciphertext.length > 0, "ciphertext must be non-empty");
  assert.ok(encrypted.blob.iv.length > 0, "iv must be non-empty");
  assert.ok(encrypted.blob.salt.length > 0, "salt must be non-empty");

  const paymentUrl = buildPaymentUrl(
    "https://kovavault.app/",
    "inv-42",
    encrypted.shareableKey
  );
  assert.equal(
    paymentUrl,
    `https://kovavault.app/pay/inv-42#key=${encrypted.shareableKey}`,
    "payment URL format must match /pay/[id]#key=..."
  );

  // Extract from full URL and from window.location.hash style fragment.
  const extractedFromUrl = extractKeyFromHash(paymentUrl);
  const extractedFromHash = extractKeyFromHash(`#key=${encrypted.shareableKey}`);
  assert.equal(extractedFromUrl, encrypted.shareableKey, "key extracted from full URL must match");
  assert.equal(extractedFromHash, encrypted.shareableKey, "key extracted from hash must match");
  assert.equal(extractKeyFromHash(""), null, "empty hash must return null");
  assert.equal(extractKeyFromHash("#other=123"), null, "missing key param must return null");
  assert.equal(extractKeyFromHash("#key=not-a-32-byte-key"), null, "short key must return null");

  const commitmentValid = await verifyCommitmentHash(
    encrypted.blob,
    encrypted.metadataHashHex
  );
  assert.equal(commitmentValid, true, "commitment hash verification must return true");

  const decrypted = await decryptInvoice(encrypted.blob, extractedFromUrl);
  assert.deepEqual(decrypted, originalPayload, "decrypted payload must match original");

  // 2. Tampering test: modify 1 character of ciphertext.
  const firstChar = encrypted.blob.ciphertext[0];
  const flippedChar = firstChar === "A" ? "B" : "A";
  const tamperedBlob = {
    ...encrypted.blob,
    ciphertext: flippedChar + encrypted.blob.ciphertext.slice(1),
  };

  const tamperedCommitmentValid = await verifyCommitmentHash(
    tamperedBlob,
    encrypted.metadataHashHex
  );
  assert.equal(
    tamperedCommitmentValid,
    false,
    "tampered ciphertext must fail commitment hash verification"
  );

  await assert.rejects(
    () => decryptInvoice(tamperedBlob, encrypted.shareableKey),
    /Failed to decrypt invoice/,
    "tampered ciphertext must be rejected by decryptInvoice"
  );

  // 3. Wrong key test: encrypt a second invoice to get a different valid 256-bit key.
  const other = await encryptInvoice({
    title: "Another Invoice",
    description: "Separate key",
    createdAt: "2026-12-17T20:05:00.000Z",
  });

  await assert.rejects(
    () => decryptInvoice(encrypted.blob, other.shareableKey),
    /Failed to decrypt invoice/,
    "wrong key must be rejected by decryptInvoice"
  );

  // 4. Stress test: 100 concurrent encryptions of identical payload must produce unique keys, IVs, salts, ciphertexts, and hashes.
  const batch = await Promise.all(
    Array.from({ length: 100 }, () => encryptInvoice(originalPayload))
  );
  assert.equal(new Set(batch.map((r) => r.shareableKey)).size, 100, "all 100 keys must be unique");
  assert.equal(new Set(batch.map((r) => r.blob.iv)).size, 100, "all 100 IVs must be unique");
  assert.equal(new Set(batch.map((r) => r.blob.salt)).size, 100, "all 100 salts must be unique");
  assert.equal(new Set(batch.map((r) => r.blob.ciphertext)).size, 100, "all 100 ciphertexts must be unique");
  assert.equal(new Set(batch.map((r) => r.metadataHashHex)).size, 100, "all 100 hashes must be unique");
  for (const item of batch) {
    assert.equal(
      await verifyCommitmentHash(item.blob, item.metadataHashHex.toUpperCase()),
      true,
      "uppercase commitment hex must verify"
    );
    assert.deepEqual(
      await decryptInvoice(item.blob, item.shareableKey),
      originalPayload,
      "batch round-trip payload must match"
    );
  }

  // 5. Large (~64KB) Unicode/emoji payload without optional clientLabel.
  const largePayload = {
    title: "UI/UX Sprint: NGN 5,000,000 (Unicode / Emoji)",
    description: "Deliverable line ✨\n".repeat(3000),
    createdAt: "2026-12-17T21:10:00.000Z",
  };
  const largeEncrypted = await encryptInvoice(largePayload);
  assert.equal(
    await verifyCommitmentHash(largeEncrypted.blob, largeEncrypted.metadataHashHex),
    true,
    "large payload commitment must verify"
  );
  assert.deepEqual(
    await decryptInvoice(largeEncrypted.blob, largeEncrypted.shareableKey),
    largePayload,
    "large payload round-trip must match"
  );

  // 6. IV tamper, salt tamper, malformed hash, and multi-param URL hash parsing.
  const flippedIv =
    (largeEncrypted.blob.iv[0] === "A" ? "B" : "A") + largeEncrypted.blob.iv.slice(1);
  await assert.rejects(
    () => decryptInvoice({ ...largeEncrypted.blob, iv: flippedIv }, largeEncrypted.shareableKey),
    /Failed to decrypt invoice/,
    "tampered IV must be rejected"
  );

  const flippedSalt =
    (largeEncrypted.blob.salt[0] === "A" ? "B" : "A") + largeEncrypted.blob.salt.slice(1);
  assert.equal(
    await verifyCommitmentHash({ ...largeEncrypted.blob, salt: flippedSalt }, largeEncrypted.metadataHashHex),
    false,
    "tampered salt must fail commitment verification"
  );
  assert.equal(
    await verifyCommitmentHash(largeEncrypted.blob, "deadbeef"),
    false,
    "short hex hash must return false"
  );

  const encodedUrl = buildPaymentUrl("https://kovavault.app///", "inv/100", largeEncrypted.shareableKey);
  assert.equal(encodedUrl, `https://kovavault.app/pay/inv%2F100#key=${largeEncrypted.shareableKey}`);
  assert.equal(
    extractKeyFromHash(`https://kovavault.app/pay/1?ref=1#foo=bar&key=${largeEncrypted.shareableKey}&baz=3`),
    largeEncrypted.shareableKey,
    "key must be extracted from multi-param URL hash"
  );
  assert.equal(extractKeyFromHash("#key=invalid!chars!here"), null, "invalid base64url chars must return null");

  // 7. Encrypted delivery proof round-trip, IV uniqueness, tamper, and wrong key.
  const deliveryPayload = {
    url: "https://github.com/kovavault/deliverable/releases/tag/v1.0",
    notes: "Final Figma exports and production build attached.",
    submittedAt: "2026-12-22T09:00:00.000Z",
  };
  const deliveryEnc1 = await encryptDelivery(deliveryPayload, encrypted.shareableKey);
  const deliveryEnc2 = await encryptDelivery(deliveryPayload, encrypted.shareableKey);
  assert.equal(deliveryEnc1.deliveryHashBytes.byteLength, 32, "deliveryHashBytes must be 32 bytes");
  assert.equal(deliveryEnc1.blob.deliveryHash.length, 64, "deliveryHash must be 64 hex chars");
  assert.notEqual(deliveryEnc1.blob.deliveryIv, deliveryEnc2.blob.deliveryIv, "delivery IV must be unique per encryption");
  assert.notEqual(deliveryEnc1.blob.deliveryIv, encrypted.blob.iv, "delivery IV must differ from invoice IV");
  assert.equal(
    await verifyDeliveryHash(deliveryEnc1.blob, deliveryEnc1.blob.deliveryHash),
    true,
    "delivery hash must verify"
  );
  assert.deepEqual(
    await decryptDelivery(deliveryEnc1.blob, encrypted.shareableKey),
    deliveryPayload,
    "decrypted delivery payload must match original"
  );

  const flippedDeliveryChar = deliveryEnc1.blob.deliveryCiphertext[0] === "A" ? "B" : "A";
  const tamperedDelivery = {
    ...deliveryEnc1.blob,
    deliveryCiphertext: flippedDeliveryChar + deliveryEnc1.blob.deliveryCiphertext.slice(1),
  };
  assert.equal(
    await verifyDeliveryHash(tamperedDelivery, deliveryEnc1.blob.deliveryHash),
    false,
    "tampered delivery ciphertext must fail hash verification"
  );
  await assert.rejects(
    () => decryptDelivery(tamperedDelivery, encrypted.shareableKey),
    /Failed to decrypt delivery/,
    "tampered delivery ciphertext must be rejected"
  );
  await assert.rejects(
    () => decryptDelivery(deliveryEnc1.blob, other.shareableKey),
    /Failed to decrypt delivery/,
    "wrong key must be rejected for delivery decryption"
  );

  console.log("All crypto.ts tests passed (round-trip, 100x concurrent uniqueness, 64KB Unicode, URL parsing, IV/salt/ciphertext tamper, wrong key, encrypted delivery proof).");
}

runTests().catch((err) => {
  console.error("crypto.test.mjs failed:", err);
  process.exit(1);
});
