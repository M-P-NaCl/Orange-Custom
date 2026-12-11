import type { ReactNode } from 'react';
import { cardAnnotationParts } from '../shared/cardAnnotations';
import { authoredContentLinks } from '../shared/contentLinks';
import { HelpTip } from './HelpTip';

function displayLinks(text: string) {
  return authoredContentLinks(text).map((part, index) => typeof part === 'string' ? part
    : <u key={index} className="card-annotation-label">{part.label}</u>);
}

export function CardText({ text, interactive = false, plain = displayLinks }: {
  text: string; interactive?: boolean; plain?: (text: string) => ReactNode;
}) {
  return <>{cardAnnotationParts(text).map((part, index) => typeof part === 'string' ? <span key={index}>{plain(part)}</span>
    : interactive ? <HelpTip key={index} text={part.note} label={part.label} className="card-annotation" />
      : <u key={index} className="card-annotation-label">{part.label}</u>)}</>;
}
