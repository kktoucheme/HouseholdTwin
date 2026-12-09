export function setMovie(video, base, poster = base + '.jpg') {
  video.pause();
  video.replaceChildren();
  const revision = new URL(import.meta.url).search;
  video.poster = poster + revision;
  for (const [ext,type] of [['mp4','video/mp4; codecs="avc1.42E01E"'], ['webm','video/webm; codecs="vp9"']]) {
    if (!video.canPlayType(type)) continue;
    const source = document.createElement('source');
    source.src = base + '.' + ext + revision;
    source.type = type.split(';')[0];
    video.append(source);
  }
  // Allow the browser to try both containers if it doesn't advertise codec support.
  if (!video.children.length) {
    for (const ext of ['mp4','webm']) {
      const source = document.createElement('source');
      source.src = base + '.' + ext + revision;
      video.append(source);
    }
  }
  video.load();
}
