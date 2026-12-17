---
title: BugHQ Documentation
description: Capture production errors, group duplicates, understand impact, and move from issue to fix.
layout: home
hero:
  name: BugHQ
  text: From first error to fix
  tagline: Capture an exception, see who it affects and follow the issue through to resolution.
  image: /overview.svg
  actions:
    - theme: brand
      text: Capture an error
      link: /getting-started
    - theme: alt
      text: Browser SDK
      link: /capture/browser
---

## Investigate an error

<!-- Icons from Hugeicons via Iconify (MIT) -->
<div class="guides">
  <a href="/capture/stacks-stx">
    <svg aria-hidden="true" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="m8.643 3.146l-1.705.788C4.313 5.147 3 5.754 3 6.75s1.313 1.603 3.938 2.816l1.705.788c1.652.764 2.478 1.146 3.357 1.146s1.705-.382 3.357-1.146l1.705-.788C19.687 8.353 21 7.746 21 6.75s-1.313-1.603-3.938-2.816l-1.705-.788C13.705 2.382 12.879 2 12 2s-1.705.382-3.357 1.146"/><path d="M20.788 11.097c.141.199.212.406.212.634c0 .982-1.313 1.58-3.938 2.776l-1.705.777c-1.652.753-2.478 1.13-3.357 1.13s-1.705-.377-3.357-1.13l-1.705-.777C4.313 13.311 3 12.713 3 11.731c0-.228.07-.435.212-.634"/><path d="M20.377 16.266c.415.331.623.661.623 1.052c0 .981-1.313 1.58-3.938 2.776l-1.705.777C13.705 21.624 12.879 22 12 22s-1.705-.376-3.357-1.13l-1.705-.776C4.313 18.898 3 18.299 3 17.318c0-.391.208-.72.623-1.052"/></g></svg>
    <strong>Stacks and stx</strong>
    <span>Report server errors and exceptions in the browser.</span>
  </a>
  <a href="/capture/vue-nuxt">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3 12c0-4.243 0-6.364 1.318-7.682S7.758 3 12 3s6.364 0 7.682 1.318S21 7.758 21 12s0 6.364-1.318 7.682S16.242 21 12 21s-6.364 0-7.682-1.318S3 16.242 3 12m0-3h18"/></svg>
    <strong>Vue and Nuxt</strong>
    <span>Capture failures in components and server renders.</span>
  </a>
  <a href="/capture/php-laravel">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m16 7l3.066 2.643C20.356 10.754 21 11.31 21 12s-.645 1.246-1.934 2.357L16 17M8 7L4.934 9.643C3.644 10.754 3 11.31 3 12s.645 1.246 1.934 2.357L8 17"/></svg>
    <strong>PHP and Laravel</strong>
    <span>Connect your exception handler to BugHQ.</span>
  </a>
  <a href="/use/issues-triage">
    <svg aria-hidden="true" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" d="M3.013 4.99c-.12 1.06.54 3.433 3.476 3.433m11.106-.043c1.24.199 3.518-.881 3.4-3.377m-.002 15.996c.06-1.056-.815-3.444-3.394-3.576m-11.147.047c-.802-.24-3.439.865-3.439 3.529"/><path d="M9.33 6.119c.024-1.02.515-3.12 2.673-3.12c1.918 0 2.583 1.62 2.673 3.12m-8.415 3.3c.12-.78 1.031-2.604 3.105-2.784c2.098-.08 4.974-.048 5.514.036c.707.063 2.415.768 2.87 2.748c.162 1.02.078 2.46.102 3.3c-.035.84.069 2.543-.096 3.42c-.12.96-.767 2.328-1.654 3.168c-1.318 1.416-4.938 2.904-8.067.144c-1.618-1.56-1.726-3.072-1.846-3.672c-.032-.322-.03-1.903-.024-3.42c-.024-1.313.007-2.578.096-2.94Z"/><path stroke-linecap="round" d="M3.013 12.899H5.95m15.043 0h-2.877m-6.113 3.6v3.78"/></g></svg>
    <strong>Triage issues</strong>
    <span>Inspect grouped errors, resolve issues and track regressions.</span>
  </a>
  <a href="/use/releases-alerts">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M15.5 18a3.5 3.5 0 1 1-7 0m10.731 0H4.77a1.769 1.769 0 0 1-1.25-3.02l.602-.603A3 3 0 0 0 5 12.256V9.5a7 7 0 0 1 14 0v2.756a3 3 0 0 0 .879 2.121l.603.603a1.77 1.77 0 0 1-1.25 3.02"/></svg>
    <strong>Releases and alerts</strong>
    <span>Connect an error to a release and notify your team.</span>
  </a>
  <a href="/reference/api">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 17s6-4.419 6-6s-6-6-6-6m8 14h8"/></svg>
    <strong>HTTP API</strong>
    <span>Send events from a custom client or automate triage.</span>
  </a>
</div>

## The error lifecycle

1. An SDK sends an event to `POST /errors` with the project's public ingest key.
2. BugHQ validates limits and calculates a stable fingerprint.
3. The event creates a new issue or increments an existing issue.
4. New issues and regressions can notify email, Slack, or Discord.
5. Owners and project members investigate, assign context, and resolve or ignore the issue.
6. An owner can optionally connect GitHub and run a guarded AI Autofix workflow.

BugHQ is under active development. Verify deployment and SDK behavior against the version you run before relying on it for a production incident process.
