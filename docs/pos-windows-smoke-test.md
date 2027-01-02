# FurkanSoğutma POS — Windows smoke test checklist

Use after installing the Windows NSIS build (unsigned) **or** on https://admin.furkansogutma.net/pos.

API: `https://api.furkansogutma.net/api/v1`  
User needs `pos.sell` (or `POS_CASHIER` / `SUPER_ADMIN`).

## AUTH

- [ ] Login
- [ ] Refresh
- [ ] POS permission

## REGISTER

- [ ] Register selection

## SALE

- [ ] Barcode scan
- [ ] Product search
- [ ] Cart
- [ ] Cash
- [ ] Card
- [ ] Bank transfer
- [ ] On account
- [ ] Split payment

## ACCOUNTING

- [ ] Current account debit
- [ ] Payment credit
- [ ] Credit limit

## INVENTORY

- [ ] Stock decreases

## RETURN

- [ ] Sale lookup
- [ ] Partial return
- [ ] Full return
- [ ] Stock increases
- [ ] Accounting reversal
- [ ] Refund

## REPORT

- [ ] Summary (admin)
- [ ] X report (admin)
- [ ] CSV (admin)

## LABELS (Xprinter XP-470B, Windows app only)

- [ ] Printer listed with driver name and USB port
- [ ] Test label: frame, text and barcode come out
- [ ] Sensor calibration stops exactly at a label edge
- [ ] 40 × 80 four-piece template: each design sits inside its own perforated piece, all four barcodes scan
- [ ] 40 × 30 template with a real product: black on white (not inverted), Turkish letters and ₺ correct
- [ ] Printed size and margins measured with a ruler
- [ ] EAN-13, CODE128 and QR read by the till's scanner
- [ ] 3 copies give exactly 3 labels
- [ ] USB unplugged: clear error, nothing prints later by itself
- [ ] Out of labels: error or warning, retry prints the rest
- [ ] Back to sale: cart is still there

## ERRORS

- [ ] Out of stock
- [ ] Credit limit
- [ ] Network
- [ ] Unauthorized

## Notes

- Windows installer is currently **unsigned** (SmartScreen may warn).
- Auto-update is not enabled in Phase 6.
- Barcode: USB keyboard-wedge scanner, suffix Enter — no vendor SDK.
