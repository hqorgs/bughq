# Hosted Autofix

Hosted generation is off by default. Only an explicit `BUGHQ_AUTOFIX_ENABLED=true` GitHub Actions variable in the production environment and all three secrets together provision the worker. Without that opt-in, the deployed API receives empty Autofix credentials.

The production deploy takes three GitHub Actions secrets on main. Use the production environment so the API and its database worker receive them only on production deployments.

- `BUGHQ_AUTOFIX_TARGET` binds one project to one upstream and base branch. Use `project-id:owner/repo:main`. Keep this value private for internal projects.
- `BUGHQ_AUTOFIX_GITHUB_TOKEN` needs access only to that repository, with read and write permissions for contents and pull requests. GitHub Actions' automatic workflow token is unrelated.
- `BUGHQ_AUTOFIX_OPENAI_API_KEY` is the provider key for the default OpenAI driver.

Redeploy main after changing secrets. Missing settings disable hosted generation. The manual prompt remains available. To disable a deployment, set the variable to false and redeploy. Revoke compromised credentials at the provider immediately.

1. Check that the API site's queue worker is active and consuming only `autofix`. The main site's worker continues to process mail and default jobs. The API worker drains for up to 610 seconds with a 630-second service stop limit. Its 720-second reservation exceeds the 600-second job timeout.
2. As the project owner, open an issue, connect the approved repository and select the approved base branch. Leaving the branch blank uses the bound branch. The connection checks the upstream identity, push access and branch tree.
3. Before choosing **Run Autofix**, confirm the incident and repository are approved for the configured model provider. The model receives incident details, repository paths and selected source files. Request URLs and raw event metadata are omitted. Review messages and traces for private data.
4. Verify a single draft PR appears against the approved branch. Check CI and review the patch before merging. Verify the deployed fix separately before resolving the issue.
