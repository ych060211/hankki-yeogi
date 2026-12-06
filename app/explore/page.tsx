import { categories } from "../restaurants";
import Discovery from "./discovery";

export default async function ExplorePage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category } = await searchParams;
  return <Discovery initialCategory={categories.find((value) => value === category)} />;
}
