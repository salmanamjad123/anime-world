import { SITE_NAME } from '@/constants/site';

export const HOME_FAQ = [
  {
    question: 'How can I watch anime online for free?',
    answer: `${SITE_NAME} lets you stream anime for free with English subtitles and dub. Search for a series and start watching.`,
  },
  {
    question: `What is ${SITE_NAME}?`,
    answer: `${SITE_NAME} is a free anime streaming site with sub and dub for popular series such as One Piece, Naruto, and Jujutsu Kaisen.`,
  },
  {
    question: 'Does Anime Village have English sub and dub?',
    answer:
      'Yes. Most series include English subtitles and English dubbed audio. Switch between them on the anime page.',
  },
] as const;

export function HomeFaq() {
  return (
    <section className="mb-12" aria-labelledby="home-faq-heading">
      <h2 id="home-faq-heading" className="mb-4 text-2xl font-bold text-white">
        Anime Village FAQ
      </h2>
      <div className="space-y-3">
        {HOME_FAQ.map((item) => (
          <details
            key={item.question}
            className="rounded-lg border border-gray-800 bg-gray-800/40 px-4 py-3"
          >
            <summary className="cursor-pointer text-sm font-medium text-white">
              {item.question}
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-gray-400">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function homeFaqJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: HOME_FAQ.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
