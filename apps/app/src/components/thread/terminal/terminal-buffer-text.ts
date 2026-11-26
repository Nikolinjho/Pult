interface BufferCell {
  getChars(): string;
  getWidth(): number;
}

interface BufferLine {
  readonly length: number;
  readonly isWrapped: boolean;
  getCell(column: number): BufferCell | undefined;
}

export interface TerminalTextBuffer {
  getLine(row: number): BufferLine | undefined;
}

interface TextCell {
  row: number;
  column: number;
  width: number;
}

export function* logicalBufferLines(buffer: TerminalTextBuffer, firstRow = 0) {
  let row = firstRow;
  let line = buffer.getLine(row);
  while (line) {
    let text = "";
    const cells: TextCell[] = [];
    let contentEnd = 0;
    do {
      const next = buffer.getLine(row + 1);
      for (let column = 0; column < line.length; column++) {
        const cell = line.getCell(column);
        const width = cell?.getWidth();
        if (!cell || !width) continue;
        const chars = cell.getChars();
        if (
          !chars &&
          column === line.length - 1 &&
          next?.isWrapped &&
          next.getCell(0)?.getWidth() === 2
        )
          continue;
        const position = { row, column, width };
        text += chars || " ";
        while (cells.length < text.length) cells.push(position);
        if (chars) contentEnd = text.length;
      }
      row++;
      line = next;
    } while (line?.isWrapped);
    yield { text: text.slice(0, contentEnd), cells };
  }
}
