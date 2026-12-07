import React from "react";
import { STORY } from "../storyData.js";

export { STORY };

export default function Story({ active = -1 }) {
  return (
    <ol className="story" aria-label="The story in four steps">
      {STORY.map(([title, text], i) => (
        <li key={title} className={active === i ? "on" : ""} aria-current={active === i ? "step" : undefined}>
          <span className="n">{i + 1}</span>
          <strong>{title}</strong>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}
