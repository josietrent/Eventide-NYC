import { assertEquals } from "@std/assert";
import { lintScripts } from "./lint-scripts.ts";
import { checkStringsFxt, validateBinaryAsset } from "./check-integrity.ts";

Deno.test("lintScripts catches Alloc slot collisions and ~s~ tokens", () => {
  const problems = lintScripts({
    pins: { "utils/globals.txt": "Alloc($Foo, 5000)\n" },
    threads: {
      "threads/bar.txt": '{$CLEO .cs}\nAlloc($Bar, 5000)\nText.PrintHelpFormatted("Hi ~s~")\n',
    },
  });
  assertEquals(problems.length, 2);
});

Deno.test("lintScripts catches >16 locals outside functions", () => {
  const locals = Array.from({ length: 17 }, (_, i) => `int v${i} = 0`).join("\n");
  const problems = lintScripts({
    pins: { "utils/globals.txt": "Alloc($player, 5000)\n" },
    threads: {
      "threads/many.txt": `{$CLEO .cs}\n${locals}\n`,
    },
  });
  assertEquals(problems.length, 1);
});

Deno.test("checkStringsFxt flags duplicate keys and ~s~", () => {
  const { keys, problems } = checkStringsFxt("KEY1 Hello ~w~world\nKEY1 Duplicate ~s~tag\n");
  assertEquals(keys.has("KEY1"), true);
  assertEquals(problems.length, 2);
});

Deno.test("validateBinaryAsset validates COL and TXD headers", () => {
  const badCol = new Uint8Array(40);
  assertEquals(validateBinaryAsset("test.col", badCol).length, 1);

  const validTxd = new Uint8Array(24);
  const view = new DataView(validTxd.buffer);
  view.setUint32(0, 0x16, true);
  view.setUint32(4, 12, true);
  assertEquals(validateBinaryAsset("test.txd", validTxd), []);
});
