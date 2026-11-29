/** @vitest-environment jsdom */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SlideTitle } from "../src/product-map";
import { SURFACE_GROUPS } from "../src/surfaces";

afterEach(cleanup);

describe("SlideTitle", () => {
  it("заменяет слово Pult в заголовке слайда на фирменный знак", () => {
    const { container } = render(
      <h2>
        <SlideTitle title="The Pult app window" />
      </h2>,
    );

    const mark = container.querySelector("span.font-bold.italic");
    expect(mark?.textContent).toBe("Pult");
    expect(container.textContent).toBe("The Pult app window");
  });

  it("рисует переданный знак вместо каждого вхождения Pult", () => {
    const { container } = render(
      <h2>
        <SlideTitle
          title="Pult and Pult"
          brandMark={<img alt="Pult logo" data-testid="mark" />}
        />
      </h2>,
    );

    expect(container.querySelectorAll("img[alt='Pult logo']")).toHaveLength(2);
    expect(container.textContent).toBe(" and ");
  });

  it("оставляет заголовок без Pult простым текстом", () => {
    const { container } = render(
      <h2>
        <SlideTitle title="Sidebar" />
      </h2>,
    );

    expect(container.innerHTML).toBe("<h2>Sidebar</h2>");
  });

  it("не трогает Pult внутри другого слова", () => {
    const { container } = render(
      <h2>
        <SlideTitle title="Pultish settings" />
      </h2>,
    );

    expect(container.querySelector("span")).toBeNull();
  });

  it("находит знак хотя бы в одном заголовке из каталога поверхностей", () => {
    expect(
      SURFACE_GROUPS.some((group) => /\bPult\b/u.test(group.title)),
    ).toBe(true);
  });
});
