import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { FiBookOpen } from 'react-icons/fi';
import AnswerMarkdown from './AnswerMarkdown';

export default function LiveReply({ playback, panel, follow }) {
  const text = useSyncExternalStore(playback.subscribe, playback.snapshot);
  const [skipped, setSkipped] = useState(false);

  useLayoutEffect(() => {
    if (follow.current && panel.current) panel.current.scrollTop = panel.current.scrollHeight;
  }, [text, panel, follow]);

  if (!text) return <div role="status" className="thinking">
    <span className="reading-bars" aria-hidden="true"><i /><i /><i /><i /></span>
    Reading your sources…
  </div>;

  return <article className="message ai live-reply">
    <div className="message-author">
      <FiBookOpen aria-hidden="true" />CodeMentor
      {!skipped && <button className="skip-playback" onClick={() => {
        playback.skip();
        setSkipped(true);
      }}>Skip animation</button>}
    </div>
    <div className="message-content"><AnswerMarkdown text={text} /></div>
  </article>;
}
