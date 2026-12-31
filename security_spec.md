# FixIt Firestore Security Specification

## 1. Data Invariants
1. A `UserProfile` belongs solely to `userId == request.auth.uid`; users cannot self-assign `technician` or `admin` roles.
2. Only verified emails (`request.auth.token.email_verified == true`) can perform write operations or hold elevated roles.
3. A `DeviceProfile` cannot exist without `ownerId == request.auth.uid`; only owner or admin can read, list, update, or delete.
4. A `Booking` starts in `status == 'pending'`, has immutable `ownerId` and `createdAt`, uses server timestamps (`request.time`), and cannot be modified by non-admins once in a terminal state (`completed`, `cancelled`).
5. Customers can only reschedule, cancel, or approve/reject a quote on their own bookings; technicians can only progress bookings where `technicianUid == request.auth.uid`.
6. `pricingRules` and `technicians` catalog documents contain zero private PII and are writable only by admins (linked technicians may update only their `availabilityStatus`).
7. `quotations`, `repairRecords`, and `warranties` reference an existing booking and restrict reads strictly to the booking owner, assigned technician (where applicable), or admin.

## 2. The "Dirty Dozen" Attack Payloads
1. **Self-Admin Escalation**: Customer creates `/users/u1` with `{ role: "admin" }`. -> `PERMISSION_DENIED`
2. **Role Tampering Update**: Customer updates `/users/u1` adding `{ role: "technician" }`. -> `PERMISSION_DENIED`
3. **Unverified Admin Email Spoof**: User with `email: "btbharath898@gmail.com", email_verified: false` reads `/bookings`. -> `PERMISSION_DENIED`
4. **Cross-User Booking Read**: Customer `u2` calls `get /bookings/FX-20261230-AAAA` owned by `u1`. -> `PERMISSION_DENIED`
5. **Blanket List Query**: Customer calls `list /bookings` without `where('ownerId', '==', uid)`. -> `PERMISSION_DENIED`
6. **Shadow Field Injection**: Customer creates `/bookings/FX-1` with extra field `isApprovedByAdmin: true`. -> `PERMISSION_DENIED`
7. **Terminal State Overwrite**: Customer updates a `cancelled` booking back to `pending`. -> `PERMISSION_DENIED`
8. **Fake Owner Creation**: Customer `u2` creates `/devices/dev1` with `ownerId: "u1"`. -> `PERMISSION_DENIED`
9. **Client Timestamp Forgery**: Customer creates `/bookings/FX-1` with hardcoded `createdAt: "2020-01-01T00:00:00Z"`. -> `PERMISSION_DENIED`
10. **ID Poisoning**: Creating `/devices/<1500-char string>` or `/devices/bad$id`. -> `PERMISSION_DENIED`
11. **Pricing Rule Tampering**: Customer updates `/pricingRules/phone_scr` to `{ partsMinInr: 1 }`. -> `PERMISSION_DENIED`
12. **Quotation Forgery**: Customer creates `/quotations/q1` for their own booking with `{ totalCost: 1 }`. -> `PERMISSION_DENIED`
