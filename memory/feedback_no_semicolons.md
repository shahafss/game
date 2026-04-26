---
name: No semicolons in TypeScript/TSX
description: Project uses semi:false Prettier config — never write semicolons at end of lines
type: feedback
---

Do not add semicolons at the end of lines in TypeScript or TSX files.

**Why:** Project Prettier config has `semi: false`. The user explicitly configured this.

**How to apply:** Write all TS/TSX code without trailing semicolons. Applies to every statement, import, and declaration.
