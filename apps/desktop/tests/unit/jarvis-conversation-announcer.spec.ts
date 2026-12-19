import { expect, test } from "@playwright/test";
import { spokenText } from "../../src/features/conversation/conversation-announcer";

// Issue #85: the reply a screen reader hears has no Markdown marks and stays short.
test("the spoken reply drops Markdown and names code blocks", () => {
  expect(spokenText("## Budget\n**Total** : 12 €, voir [le tableau](https://x.test).")).toBe(
    "Budget Total : 12 €, voir le tableau.",
  );
  expect(spokenText("Voici :\n```bash\nrm -rf /tmp/x\n```\nFini.")).toBe("Voici : (code) Fini.");
  const long = spokenText("mot ".repeat(400));
  expect(long.length).toBeLessThanOrEqual(601);
  expect(long.endsWith("…")).toBe(true);
});
