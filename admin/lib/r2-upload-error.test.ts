import assert from "node:assert/strict";
import { it } from "node:test";
import { r2ErrorCode, r2UploadMessage } from "./r2-upload-error.ts";

it("reports only the R2 error code, never signature details", () => {
  const body =
    "<Error><Code>SignatureDoesNotMatch</Code><AWSAccessKeyId>AKIA1</AWSAccessKeyId><StringToSign>gizli</StringToSign></Error>";
  const message = r2UploadMessage(403, r2ErrorCode(body));
  assert.match(message, /R2 403 SignatureDoesNotMatch/);
  assert.doesNotMatch(message, /AKIA1|gizli/);
  assert.equal(r2ErrorCode("<html>Forbidden</html>"), null);
  assert.equal(r2UploadMessage(500, null), "Görsel yüklenemedi (R2 500)");
});
