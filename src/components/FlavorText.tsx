export function FlavorText({ text }: { text?: string }) {
  const content = text?.trim();
  return content ? <p className="flavor-text">{content}</p> : null;
}
