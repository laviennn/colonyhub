# SKILLS.md — Available Skills Reference

Reference list of active agent skills available globally (`~/.gemini/config/skills/`, `~/.claude/skills/`, and Marketplace plugins) and how they apply to the colonyhub repository.

> [!IMPORTANT]
> **Priority rule:** Colonyhub brand guidelines (`documents/Brand Identity Guidelines — colonyhub 2.pdf`), confirmed decisions (`documents/06-delivery/decision-log.md`), and UI/UX baseline (`documents/04-design/ui-ux-baseline.md`) always take precedence over generic skill recommendations (e.g. colonyhub mandates Inter for body font; sentence case or lowercase headlines).

---

## 1. Product & Architecture Thinking

### `brainstorming`
- **Location**: `~/.gemini/config/skills/brainstorming/SKILL.md` (and `~/.claude/skills/brainstorming/SKILL.md`)
- **Source**: [obra/superpowers/skills/brainstorming](https://github.com/obra/superpowers/blob/main/skills/brainstorming/SKILL.md)
- **Purpose**: Clarify requirements, explore alternatives, compare trade-offs, and produce design docs before writing code or creative assets.
- **When to use**: Before creating any new features, building components, adding major functionality, modifying critical behavior, or planning non-trivial architectural changes.

### `superpowers`
- **Location**: `~/.gemini/config/plugins/superpowers/`
- **Capabilities**:
  - `systematic-debugging`: Root cause diagnosis before proposing fixes.
  - `test-driven-development`: Red-Green-Refactor workflow.
  - `writing-plans`: Step-by-step implementation plans before touching code.
  - `verification-before-completion`: Run and verify evidence before claiming work is done.

---

## 2. Design, UI & Craft

### `design-taste-frontend`
- **Location**: `~/.gemini/config/skills/design-taste-frontend/SKILL.md`
- **Purpose**: Art direction and layout craft for marketing and editorial pages. Curated typography, rhythm, and editorial composition.

### `antislop*`
- **Location**: `~/.gemini/config/skills/antislop*/`
- **Modules**: `antislop` (core), `antislop-ui`, `antislop-copywriting`, `antislop-code`, `antislop-layoutmobile`, `antislop-human`.
- **Purpose**: Anti-AI-slop guardrails for human copywriting, accessible touch targets, contrast compliance, and clean code comments.

### `impeccable`
- **Location**: `~/.gemini/config/skills/impeccable/SKILL.md`
- **Purpose**: UI audit, critique, typography tuning (`typeset`), polish, and component micro-interactions.

---

## 3. Engineering & Code Quality

### `code-review-skill`
- **Location**: `~/.gemini/config/skills/code-review-skill/SKILL.md`
- **Purpose**: Comprehensive PR review, architectural review, security audit, and performance checks across TypeScript, Next.js, and React.

### `composition-patterns`
- **Location**: `~/.gemini/config/skills/composition-patterns/SKILL.md`
- **Purpose**: Clean, scalable React compound components, render props, and context providers without boolean prop explosion.

### `web-design-guidelines`
- **Location**: `~/.gemini/config/skills/web-design-guidelines/SKILL.md`
- **Purpose**: 100+ checks for accessibility (WCAG 2.2 AA), touch targets, performance, keyboard navigation, and responsive UX.

---

## 4. 3D & Graphics

### `threejs-*`
- **Location**: `~/.gemini/config/skills/threejs-*/`
- **Purpose**: Three.js fundamentals, raymarched SDF shaders, shaders, performance optimization, and loading pipelines. Restricted in colonyhub to the hero "living colony" visual.

---

## 5. Search & Discovery

### `seo-geo-aeo`
- **Location**: `~/.gemini/config/skills/seo-geo-aeo/SKILL.md`
- **Purpose**: Technical SEO, Generative Engine Optimization (GEO for Perplexity, ChatGPT Search, Gemini), and Answer Engine Optimization (AEO) alongside `documents/05-engineering/SEO.md`.
