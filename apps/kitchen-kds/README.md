# `apps/kitchen-kds` — Reserved for Prompt 2

This directory is intentionally reserved for **Prompt 2: Kitchen KDS Ops App (React Native — iOS & Android Tablets)**.

Per project direction, Prompt 1 delivers:
1. `packages/shared-contracts` — Canonical TypeScript + Zod contracts (`KdsStationTicketDTO`, `KdsMilestoneMutation`, `KdsAuto86Mutation`, `KdsKitchenLoadMutation`, `KdsSealPhotoMutation`, `KdsRiderPingMutation`, `RealtimeEventEnvelope`, `Order`, `Menu`, `VirtualBrand`, `Cart`).
2. `apps/api` — Shared Fastify REST & WebSocket/SSE backend with role-protected `/v1/kds/*` endpoints and `KDS_OPERATOR` channel authorization.
3. `apps/customer-app` — D2C Customer Ordering Mobile App.

Once Prompt 1 is reviewed and Prompt 2 is supplied, `apps/kitchen-kds` will be scaffolded here to plug directly into `@kitchenroof/shared-contracts` and `apps/api` with zero contract mismatches.
