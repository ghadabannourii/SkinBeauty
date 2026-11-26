/**
 * Rendu Markdown minimal et sûr pour les réponses du backend.
 *
 * Le HTML brut n'est jamais exécuté, les images distantes sont supprimées
 * (aucun appel réseau déclenché par un message) et seuls les liens http(s)
 * restent cliquables. Le texte est toujours fourni par ai-service : ce
 * composant n'interprète aucune donnée de santé côté navigateur.
 */
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface AiMarkdownProps {
  content: string;
  className?: string;
}

const DISALLOWED_ELEMENTS = [
  "img",
  "iframe",
  "script",
  "style",
  "form",
  "input",
  "button",
  "video",
  "audio",
  "svg",
];

export function AiMarkdown({ content, className }: AiMarkdownProps) {
  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={DISALLOWED_ELEMENTS}
        unwrapDisallowed
        components={{
          a: ({ href, children }) => {
            const safeHref = href && /^https?:\/\//i.test(href) ? href : undefined;
            if (!safeHref) return <span>{children}</span>;
            return (
              <a href={safeHref} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
