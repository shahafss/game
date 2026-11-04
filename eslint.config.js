import js from "@eslint/js"
import tseslint from "typescript-eslint"
import prettierConfig from "eslint-config-prettier"

// Node globals for scripts/ (the "globals" package is not a dependency).
const NODE_GLOBALS = {
  process: "readonly",
  console: "readonly",
  Buffer: "readonly",
  URL: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
}

const VUE_SIDE_MESSAGE =
  "Constitution I: Vue code must not import from src/game/ except PhaserBridge. Use bridge commands (cmd:*) and events (run:*, meta:*); shared data and types are allowed from @/data and @/types."

const SHARED_MESSAGE =
  "Constitution I: shared modules (src/data, src/types) must not import Vue, Phaser, composables, components or src/game/. They also must not import the API layer (src/api). They also must not import npm packages (the server compiles these folders too). They stay pure so both sides can use them. Allowed: relative files, @/data and @/types."

const SHARED_GLOBALS_MESSAGE =
  "Constitution I: shared modules (src/data, src/types) must not use browser globals. The server compiles these folders and has no DOM, and @types/node still declares localStorage, sessionStorage and navigator."

const SHARED_GLOBAL_NAMES = [
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "navigator",
  "location",
  "self",
]

const HERO_ART_MESSAGE =
  "Constitution I: the shared hero art module (src/heroArt) must not import Vue, Phaser, composables, components, src/game/, src/api or App. Phaser and Vue both use it, so it stays pure; allowed: @/types, @/data, relative files and asset URLs."

const ITEM_ART_MESSAGE =
  "Constitution I: the shared item art module (src/itemArt) must not import Vue, Phaser, composables, components, src/game/, src/api or App. Phaser and Vue both use it, so it stays pure; allowed: @/types, @/data, @/heroArt/looks, @/styles/tokens, relative files and asset URLs."

const ITEM_ART_GLOBALS_MESSAGE =
  "Constitution I: the shared item art module (src/itemArt) must not use browser globals. Phaser and Vue both use it; DOM access belongs to the caller."

const SCRIPTS_ALIAS_MESSAGE =
  "scripts/ run under Node's type stripping, which cannot resolve the @/ alias: use relative imports with the .ts extension (feature 017, research R2)."

const HERO_ART_GLOBALS_MESSAGE =
  "Constitution I: the shared hero art module (src/heroArt) must not use browser globals. Phaser and Vue both use it; DOM access belongs to the caller."

const API_LAYER_MESSAGE =
  "Constitution I: the API layer (src/api) must not import Vue, Phaser, composables, components, src/game/ or App. useAuth wires it up through configureApi; shared data and types are allowed from @/data and @/types."

const API_FROM_UI_MESSAGE =
  "Constitution I: components must not import @/api directly. Network calls go through useAuth so they stay in one place."

export default tseslint.config(
  // Ignore build output and generated directories
  {
    ignores: ["dist/**", "node_modules/**", "coverage/**", "cypress/**"],
  },

  // Base JS recommended
  js.configs.recommended,

  // TypeScript recommended (no type-checked — fast, no project ref needed)
  ...tseslint.configs.recommended,

  // Disable all formatting rules that Prettier owns
  prettierConfig,

  // Project-wide rule overrides
  {
    rules: {
      // ---------- TypeScript ----------
      "@typescript-eslint/no-explicit-any": "error",

      // Prefer `import type` for type-only imports (autofixable)
      "@typescript-eslint/consistent-type-imports": [
        "error",
        {
          prefer: "type-imports",
          fixStyle: "separate-type-imports", // keeps value and type imports in separate statements
        },
      ],

      // Disallow inline `import { type Foo }` — must use top-level `import type`
      "@typescript-eslint/no-import-type-side-effects": "error",

      // Unused variables — turn off base rule, use TS-aware version
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          args: "all",
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],

      // Warn on non-null assertions — common footgun with Phaser APIs
      "@typescript-eslint/no-non-null-assertion": "warn",

      // ---------- General ----------
      "no-console": "off",
    },
  },

  // ---------- Import boundary guard (Constitution Principle I) ----------
  // Phaser (src/game/) and Vue (src/components, src/composables, src/App.tsx, src/main.ts) talk
  // only through src/game/PhaserBridge.ts. Shared modules (src/data, src/types) stay free of both.
  // The Vue folder src/components/game/ is Vue code: never match it with a `**/game/*` glob, and
  // keep each relative-path regex anchored to the depth of the files it applies to.
  // Accepted limit: dynamic import() is not checked by no-restricted-imports.

  // Phaser side: no Vue, no composables, no components.
  {
    files: ["src/game/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "vue",
              message:
                "Constitution I: Phaser code (src/game/) must not import Vue. Talk to Vue through PhaserBridge events; shared data and types live in src/data and src/types.",
            },
          ],
          patterns: [
            {
              group: [
                "@/composables",
                "@/composables/*",
                "@/components",
                "@/components/*",
                "@/App",
                "@vue/*",
              ],
              message:
                "Constitution I: Phaser code (src/game/) must not import composables, components, App or @vue/* packages. Use PhaserBridge events (run:*, meta:*, cmd:*); shared data and types are allowed from @/data and @/types.",
            },
            {
              regex: "^(\\.\\./)+(composables|components)(/|$)|^(\\.\\./)+App(\\.tsx)?$",
              message:
                "Constitution I: Phaser code (src/game/) must not import composables, components or App (relative path). Use PhaserBridge events; shared data and types are allowed from @/data and @/types.",
            },
          ],
        },
      ],
    },
  },

  // Vue side: no imports from src/game/ except PhaserBridge. Relative regexes are anchored to
  // the folder depth of the files they apply to. If a component folder is added at a deeper
  // level than src/components/*/*/, it needs its own block here. A file placed directly in
  // src/components/ (no subfolder) matches neither component block and is not guarded.
  {
    files: ["src/components/*/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/game/*", "!@/game/PhaserBridge"],
              message: VUE_SIDE_MESSAGE,
            },
            {
              regex: "^\\.\\./\\.\\./game/(?!PhaserBridge$)",
              message: VUE_SIDE_MESSAGE,
            },
            { group: ["@/api", "@/api/*"], message: API_FROM_UI_MESSAGE },
            { regex: "^\\.\\./\\.\\./api(/|$)", message: API_FROM_UI_MESSAGE },
          ],
        },
      ],
    },
  },
  {
    files: ["src/components/*/*/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/game/*", "!@/game/PhaserBridge"],
              message: VUE_SIDE_MESSAGE,
            },
            {
              regex: "^(\\.\\./){3}game/(?!PhaserBridge$)",
              message: VUE_SIDE_MESSAGE,
            },
            { group: ["@/api", "@/api/*"], message: API_FROM_UI_MESSAGE },
            { regex: "^(\\.\\./){3}api(/|$)", message: API_FROM_UI_MESSAGE },
          ],
        },
      ],
    },
  },
  {
    // Depth-anchored: a subfolder under src/composables/ would need its own block with a
    // `^(\.\./){2}game/` regex.
    files: ["src/composables/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/game/*", "!@/game/PhaserBridge"],
              message: VUE_SIDE_MESSAGE,
            },
            {
              regex: "^\\.\\./game/(?!PhaserBridge$)",
              message: VUE_SIDE_MESSAGE,
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/App.tsx", "src/main.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/game/*", "!@/game/PhaserBridge"],
              message: VUE_SIDE_MESSAGE,
            },
            {
              regex: "^\\./game/(?!PhaserBridge$)",
              message: VUE_SIDE_MESSAGE,
            },
          ],
        },
      ],
    },
  },

  // API layer (feature 006): pure HTTP code. useAuth injects the TokenStore and the
  // session-ended callback through configureApi, so nothing here reaches Vue or the game.
  {
    files: ["src/api/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "vue", message: API_LAYER_MESSAGE },
            { name: "phaser", message: API_LAYER_MESSAGE },
          ],
          patterns: [
            {
              group: [
                "@/composables",
                "@/composables/*",
                "@/components",
                "@/components/*",
                "@/game",
                "@/game/*",
                "@/App",
                "@vue/*",
              ],
              message: API_LAYER_MESSAGE,
            },
            {
              regex: "^(\\.\\./)+(composables|components|game)(/|$)|^(\\.\\./)+App(\\.tsx)?$",
              message: API_LAYER_MESSAGE,
            },
          ],
        },
      ],
    },
  },

  // Build scripts (feature 017): run by Node directly, so Node globals apply and the
  // same TypeScript rules as src (set project-wide above) cover them.
  {
    files: ["scripts/**/*.ts"],
    languageOptions: { globals: NODE_GLOBALS },
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["@/*"], message: SCRIPTS_ALIAS_MESSAGE }] },
      ],
    },
  },

  // Shared hero art module (feature 017): used by Phaser (the run hero) and Vue (the lobby
  // canvas), so it stays free of both and of the browser globals.
  {
    files: ["src/heroArt/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...SHARED_GLOBAL_NAMES.map((name) => ({ name, message: HERO_ART_GLOBALS_MESSAGE })),
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "vue", message: HERO_ART_MESSAGE },
            { name: "phaser", message: HERO_ART_MESSAGE },
          ],
          patterns: [
            {
              group: [
                "@/composables",
                "@/composables/*",
                "@/components",
                "@/components/*",
                "@/game",
                "@/game/*",
                "@/App",
                "@/api",
                "@/api/*",
                "@vue/*",
              ],
              message: HERO_ART_MESSAGE,
            },
            {
              regex: "^(\\.\\./)+(composables|components|game|api)(/|$)|^(\\.\\./)+App(\\.tsx)?$",
              message: HERO_ART_MESSAGE,
            },
          ],
        },
      ],
    },
  },

  // Shared item art module (feature 025): used by Phaser (the ground drops) and Vue (the
  // inventory tiles), so it stays free of both and of the browser globals.
  {
    files: ["src/itemArt/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...SHARED_GLOBAL_NAMES.map((name) => ({ name, message: ITEM_ART_GLOBALS_MESSAGE })),
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "vue", message: ITEM_ART_MESSAGE },
            { name: "phaser", message: ITEM_ART_MESSAGE },
          ],
          patterns: [
            {
              group: [
                "@/composables",
                "@/composables/*",
                "@/components",
                "@/components/*",
                "@/game",
                "@/game/*",
                "@/App",
                "@/api",
                "@/api/*",
                "@vue/*",
              ],
              message: ITEM_ART_MESSAGE,
            },
            {
              regex: "^(\\.\\./)+(composables|components|game|api)(/|$)|^(\\.\\./)+App(\\.tsx)?$",
              message: ITEM_ART_MESSAGE,
            },
          ],
        },
      ],
    },
  },

  // Shared modules: pure data and types, free of Vue, Phaser and both sides.
  {
    files: ["src/data/**/*.ts", "src/types/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...SHARED_GLOBAL_NAMES.map((name) => ({ name, message: SHARED_GLOBALS_MESSAGE })),
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "vue", message: SHARED_MESSAGE },
            { name: "phaser", message: SHARED_MESSAGE },
            { name: "nanoid", message: SHARED_MESSAGE },
          ],
          patterns: [
            {
              group: [
                "@/composables",
                "@/composables/*",
                "@/components",
                "@/components/*",
                "@/game",
                "@/game/*",
                "@/App",
                "@vue/*",
                "@/api",
                "@/api/*",
              ],
              message: SHARED_MESSAGE,
            },
            {
              regex: "^(\\.\\./)+(composables|components|game|api)(/|$)|^(\\.\\./)+App(\\.tsx)?$",
              message: SHARED_MESSAGE,
            },
          ],
        },
      ],
    },
  }
)
