import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AiMarkdown } from "./AiMarkdown";

describe("AiMarkdown — rendu sûr des réponses backend", () => {
  it("render le Markdown GFM sans exécuter le HTML brut", () => {
    const { container } = render(
      <AiMarkdown
        content={
          '**Réponse sourcée**\n\n| Étape | Statut |\n| --- | --- |\n| 1 | ok |\n\n<img src="x" onerror="alert(1)" />'
        }
      />,
    );

    expect(screen.getByText("Réponse sourcée").tagName).toBe("STRONG");
    expect(container.querySelector("table")).toBeInTheDocument();
    expect(container.querySelector("img")).not.toBeInTheDocument();
    expect(container.querySelector("script")).not.toBeInTheDocument();
  });

  it("ne rend pas les liens javascript: cliquables", () => {
    const { container } = render(<AiMarkdown content={"[clic](javascript:alert(1))"} />);

    expect(screen.getByText("clic").tagName).toBe("SPAN");
    expect(container.querySelector("a")).not.toBeInTheDocument();
  });

  it("autorise uniquement les liens http(s) avec un rel sûr", () => {
    const { container } = render(<AiMarkdown content={"[doc](https://example.org/doc)"} />);

    const link = container.querySelector("a");
    expect(link).toHaveAttribute("href", "https://example.org/doc");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});
