---
name: response-schema
description: Use when a PR changes the shape of data an endpoint returns - DTO mappers, serializers, zod/JSON schemas, ORM selects. Flag changed types, nullability, required fields and enum values in responses.
type: rubric
---

# Response schema

Clients parse responses. Any change to what they receive must be intentional and safe.

## Rules
1. **Type change** of a response field (`number` → `string`, `id: number` → `id: uuid string`) → CRITICAL.
2. **Nullability:** a field that was always present becomes optional/nullable → CRITICAL (clients crash on `undefined`).
3. **Enum:** removing an enum value → CRITICAL; adding one → WARNING (exhaustive client switches break).
4. **Collections:** object → array or array → paginated `{ items, next }` → CRITICAL.
5. **Units/format:** seconds → milliseconds, date string format, money as float vs cents → CRITICAL.
6. The source of truth is the schema/DTO in the diff; if a handler returns data that bypasses
   the schema (no serializer), flag it as WARNING.

## Good
```ts
export const Comment = z.object({
  id: z.string(),
  body: z.string(),
  author: z.string(),
  created_at: z.string(),          // unchanged
  edited_at: z.string().nullable(), // NEW, additive → fine
});
```

## Bad
```ts
- created_at: z.string(),
+ createdAt: z.number(),   // renamed AND type changed: both break clients
```
