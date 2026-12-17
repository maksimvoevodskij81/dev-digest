import { describe, it, expect } from "vitest";
import { lintWorkflow, zipBlob } from "./helpers";

const SHA = "a".repeat(40);
const good = `name: x
on:
  pull_request:
    types: [opened]
permissions:
  contents: read
  pull-requests: write
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA} # v4
      # placeholder: uses: devdigest/review-action@v1
      - run: node .devdigest/runner/index.js
        env:
          PR_NUMBER: \${{ github.event.pull_request.number }}
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
`;

describe("lintWorkflow", () => {
  it("accepts the generated shape", () => expect(lintWorkflow(good, "github_review")).toEqual([]));

  it("permissions: extra, missing, write-all and post mode none", () => {
    expect(lintWorkflow(good.replace("  pull-requests: write", "  pull-requests: write\n  issues: write"), "github_review")).toContain("permissions");
    expect(lintWorkflow(good.replace("  pull-requests: write\n", ""), "github_review")).toContain("permissions");
    expect(lintWorkflow(good.replace(/permissions:\n  contents: read\n  pull-requests: write/, "permissions: write-all"), "github_review")).toContain("permissions");
    expect(lintWorkflow(good.replace("  pull-requests: write\n", ""), "none")).toEqual([]);
    expect(lintWorkflow(good, "none")).toContain("permissions");
  });

  it("pull_request_target", () => {
    expect(lintWorkflow(good.replace("pull_request:", "pull_request_target:"), "github_review")).toContain("pullRequestTarget");
  });

  it("unpinned action, but not local or commented uses", () => {
    expect(lintWorkflow(good.replace(`@${SHA}`, "@v4"), "github_review")).toContain("unpinnedAction");
    expect(lintWorkflow(good.replace(`actions/checkout@${SHA}`, "./local"), "github_review")).toEqual([]);
  });

  it("github.event in run (inline and block), not in env", () => {
    expect(lintWorkflow(good.replace("node .devdigest/runner/index.js", 'echo "${{ github.event.pull_request.title }}"'), "github_review")).toContain("eventInRun");
    const block = good.replace("      - run: node .devdigest/runner/index.js", "      - run: |\n          echo hi\n          echo ${{ github.event.pull_request.body }}");
    expect(lintWorkflow(block, "github_review")).toContain("eventInRun");
  });

  it("event text in run: any spacing, functions and head_ref; event_name is safe", () => {
    const run = (expr: string) => lintWorkflow(good.replace("node .devdigest/runner/index.js", `echo "\${{${expr}}}"`), "github_review");
    for (const bad of ["github.event.pull_request.title", " github.head_ref ", " toJSON(github.event) "]) {
      expect(run(bad), bad).toContain("eventInRun");
    }
    expect(run(" github.event_name ")).toEqual([]);
  });

  it("secret literal", () => {
    expect(lintWorkflow(good + "# sk-or-v1-abcdefghijklmnop\n", "github_review")).toContain("secretLiteral");
  });
});

describe("job-level permissions", () => {
  it("flags a job block that overrides the top-level one", () => {
    expect(lintWorkflow(good + "\njobs:\n  x:\n    permissions: write-all\n", "github_review")).toContain("permissions");
  });
});

describe("zipBlob", () => {
  it("decodes base64 to a blob", () => expect(zipBlob(btoa("PK")).size).toBe(2));
});
