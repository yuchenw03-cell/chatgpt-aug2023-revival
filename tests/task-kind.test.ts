import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyPython, VERBS } from "../app/task-kind.ts";

test("python task verbs follow the demo evidence (files: working, maths/plots: calculating)", () => {
  // OpenAI demo: listing the columns of an uploaded music.csv -> "Working..."
  assert.equal(
    classifyPython("import pandas as pd\ndf = pd.read_csv('/mnt/data/music.csv')\ndf.columns"),
    "working"
  );
  // OpenAI demo: graphing 1/sin(x) and zooming in -> "Calculating..."
  assert.equal(
    classifyPython(
      "import numpy as np\nimport matplotlib.pyplot as plt\nx = np.linspace(0.01, 1, 400)\nplt.plot(x, 1/np.sin(x))\nplt.show()"
    ),
    "calculating"
  );
  assert.equal(classifyPython("sum(i*i for i in range(10))"), "calculating");
  // Saving the chart itself is still a plotting turn.
  assert.equal(
    classifyPython("x = np.linspace(0, 1)\nplt.plot(x, x**2)\nplt.savefig('/mnt/data/chart.png', dpi=150)"),
    "calculating"
  );
  // ...but reading data alongside it is file work.
  assert.equal(
    classifyPython("df = pd.read_csv('/mnt/data/a.csv')\ndf.plot()\nplt.savefig('/mnt/data/c.png')"),
    "working"
  );
  assert.equal(classifyPython("with open('notes.txt') as f: print(f.read())"), "working");
  assert.equal(classifyPython(""), undefined);
  assert.deepEqual(VERBS.calculating, ["Calculating...", "Finished calculating"]);
  assert.deepEqual(VERBS.working, ["Working...", "Finished working"]);
});
