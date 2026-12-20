import { useEffect, useId, useRef, useState } from 'react';
import { eventImageTypes } from './event-image';

export function EventImageInput({ required = false }: { required?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const noticeId = useId();
  const [preview, setPreview] = useState<string>();

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  return <div className="event-image-field">
    <label>公演画像{!required && '（任意）'} <input
      ref={input}
      name="image"
      type="file"
      accept={eventImageTypes}
      aria-describedby={noticeId}
      required={required}
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        setPreview(file ? URL.createObjectURL(file) : undefined);
      }}
    /></label>
    <p id={noticeId}>アップロードした画像はインターネット上に公開されます。個人情報や公開できない情報が含まれていないかご確認ください。</p>
    {preview && <>
      <img className="event-image-preview" src={preview} alt="選択した公演画像のプレビュー" />
      <button className="button-secondary" type="button" onClick={() => {
        if (input.current) {
          input.current.value = '';
          input.current.focus();
        }
        setPreview(undefined);
      }}>選択を取り消す</button>
    </>}
  </div>;
}
