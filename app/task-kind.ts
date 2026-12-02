/**
 * Python task kind for the expander verb.
 *
 * July 2023 production only used "Working..." / "Finished working". OpenAI's
 * own Code Interpreter demos also show "Calculating..." / "Finished
 * calculating" for pure maths/plotting turns (e.g. graphing 1/sin(x)), while
 * file analysis (listing the columns of music.csv) said "Working...".
 * Reconstruction rule: code that touches files is "working"; self-contained
 * computation or plotting is "calculating".
 */
export type PythonTask = "working" | "calculating";
const FILE_IO =
  /\/mnt\/data|\bopen\(|read_(csv|excel|json|table|parquet|sql|pickle|fwf|html|xml)|\bto_(csv|excel|json|parquet|pickle)\(|os\.(listdir|walk|path)|\bglob\b|\bPath\(|zipfile|shutil|PdfReader|Image\.open|np\.(load|save)/;
/** Saving a chart is plot output, not file work (demo: graphing 1/sin(x)). */
const SAVEFIG = /\.savefig\((?:[^()]|\([^()]*\))*\)/g;
export function classifyPython(code: string): PythonTask | undefined {
  if (!code.trim()) return undefined;
  return FILE_IO.test(code.replace(SAVEFIG, "")) ? "working" : "calculating";
}
export const VERBS: Record<PythonTask, [string, string]> = {
  working: ["Working...", "Finished working"],
  calculating: ["Calculating...", "Finished calculating"],
};
