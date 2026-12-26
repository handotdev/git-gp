// Only browsers see the private fragment. Two public path segments leave
// every one-segment GitHub username available.
export const invitePath = '/race/join'
export const isInvitePath = (path: string) => path === invitePath || path === invitePath + '/'

export const homeCard = {
  title: 'git.gp - Race your commits',
  description:
    'Race through a city built from your GitHub contributions. Set the fastest lap or challenge a friend.',
  image: '/og.jpg?v=2',
  alt: 'git.gp - Your commits build the track.',
}
export const inviteCard = {
  title: 'Race me on git.gp',
  description: 'You’ve got the blue car. Race head-to-head on a track built from GitHub commits.',
  image: '/og-race.jpg',
  alt: 'Blue and red race cars side by side on a wet city circuit at night in git.gp.',
}

export function cardMeta(card: typeof homeCard, origin: string) {
  const image = origin + card.image
  return {
    description: card.description,
    'og:title': card.title,
    'og:description': card.description,
    'og:image': image,
    'og:image:alt': card.alt,
    'twitter:title': card.title,
    'twitter:description': card.description,
    'twitter:image': image,
    'twitter:image:alt': card.alt,
  }
}

// The host enters and leaves a lobby without a document navigation.
export function showCard(card: typeof homeCard) {
  document.title = card.title
  for (const [key, value] of Object.entries(cardMeta(card, location.origin))) {
    const tag = document.querySelector<HTMLMetaElement>(`meta[name="${key}"],meta[property="${key}"]`)
    if (tag) tag.content = value
  }
}
