// Stories added through the inbox (data/inbox/, see docs/ai-access.md).
// The inbox check writes them to data/contributed/stories.json, apart from
// the live layer's data/news.json, so neither one overwrites the other.
// This adds them to the live layer's stories, so the page shows them the
// same way: on the globe, in their section and in search.

// How long a section keeps a story, from settings.json.
function maxAgeHours(settings, category) {
  const news = settings.news || {};
  const section = (news.categories || []).find((c) => c.id === category);
  return section?.max_age_hours || news.max_age_hours || 48;
}

export function withContributed(news, contributed, settings) {
  const extra = (contributed?.stories || []).filter((story) => {
    const published = Date.parse(story.published_at || "");
    if (Number.isNaN(published)) return false;
    return Date.now() - published <= maxAgeHours(settings, story.category) * 3600 * 1000;
  });
  if (!extra.length) return news;
  // Newest first, the same as the live layer's stories.
  const stories = [...(news.stories || []), ...extra]
    .sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
  // The newer of the two times, so an open page notices a new contributed story.
  const updated_at = [news.updated_at, contributed.updated_at].filter(Boolean).sort().pop();
  return { ...news, stories, updated_at };
}
