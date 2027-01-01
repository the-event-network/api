export interface CapturedOutput {
  text: () => string;
  restore: () => void;
}

function capture(stream: NodeJS.WriteStream): CapturedOutput {
  const chunks: string[] = [];
  const spy = jest
    .spyOn(stream, "write")
    .mockImplementation((chunk: unknown): boolean => {
      chunks.push(String(chunk));
      return true;
    });
  return {
    text: () => chunks.join(""),
    restore: () => spy.mockRestore(),
  };
}

export function captureStdout(): CapturedOutput {
  return capture(process.stdout);
}

export function captureStderr(): CapturedOutput {
  return capture(process.stderr);
}
