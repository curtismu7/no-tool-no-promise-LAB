import stories from "../../content/stories.json" with { type: "json" };
import { AIRLINE } from "../../server/src/brand/airlineBrand.js";

// Fixed story text, with the shared brand as the only cast value. This lab has no vertical packs.
export const STORY = stories.map(({ title, say }) => [title, say.replaceAll("{{castBrand}}", AIRLINE.name)]);
