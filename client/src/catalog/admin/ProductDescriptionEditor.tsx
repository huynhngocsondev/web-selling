import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Bold, Heading2, ImagePlus, Italic, List, ListOrdered } from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import type { DescriptionDocument } from '../product-description';
import { legacyDescriptionDocument } from '../product-description';

interface Props {
  document: DescriptionDocument | null;
  legacyText: string;
  disabled: boolean;
  onChange: (document: DescriptionDocument) => void;
  onInsertImage: (file: File) => string;
  onDraftChange: (dirty: boolean) => void;
}

export default function ProductDescriptionEditor({
  document,
  legacyText,
  disabled,
  onChange,
  onInsertImage,
  onDraftChange,
}: Props) {
  const imageButtonRef = useRef<HTMLButtonElement>(null);
  const [imageOpen, setImageOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState('');
  const [error, setError] = useState('');
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        link: false,
        underline: false,
      }),
      Image.configure({ allowBase64: false }),
    ],
    content: document ?? legacyDescriptionDocument(legacyText),
    immediatelyRender: false,
    onUpdate: ({ editor: current }) => onChange(current.getJSON() as DescriptionDocument),
    editorProps: {
      attributes: {
        'aria-label': 'Nội dung mô tả sản phẩm',
        class:
          'min-h-48 rounded-b-md px-4 py-3 text-sm leading-7 text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold [&_img]:my-4 [&_img]:max-h-60 [&_img]:max-w-[min(100%,20rem)] [&_img]:rounded-md [&_img]:object-contain [&_li]:ml-6 [&_ol]:list-decimal [&_ul]:list-disc',
      },
    },
  });
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive('bold') ?? false,
      italic: current?.isActive('italic') ?? false,
      heading: current?.isActive('heading', { level: 2 }) ?? false,
      bulletList: current?.isActive('bulletList') ?? false,
      orderedList: current?.isActive('orderedList') ?? false,
    }),
  });
  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [disabled, editor]);

  function closeImage() {
    setImageOpen(false);
    setFile(null);
    setAlt('');
    setError('');
    onDraftChange(false);
    imageButtonRef.current?.focus();
  }

  function insertImage() {
    if (!file || !alt.trim() || alt.trim().length > 300) {
      setError('Chọn tệp ảnh và nhập mô tả ảnh (tối đa 300 ký tự).');
      return;
    }
    const images = editor?.getJSON().content?.filter((node) => node.type === 'image').length ?? 0;
    if (images >= 10) {
      setError('Mỗi mô tả chỉ được chèn tối đa 10 ảnh.');
      return;
    }
    const src = onInsertImage(file);
    editor?.chain().focus().setImage({ src, alt: alt.trim() }).run();
    closeImage();
  }

  const tools = [
    {
      label: 'Tiêu đề',
      icon: Heading2,
      active: state?.heading,
      run: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: 'In đậm',
      icon: Bold,
      active: state?.bold,
      run: () => editor?.chain().focus().toggleBold().run(),
    },
    {
      label: 'In nghiêng',
      icon: Italic,
      active: state?.italic,
      run: () => editor?.chain().focus().toggleItalic().run(),
    },
    {
      label: 'Danh sách',
      icon: List,
      active: state?.bulletList,
      run: () => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      label: 'Danh sách số',
      icon: ListOrdered,
      active: state?.orderedList,
      run: () => editor?.chain().focus().toggleOrderedList().run(),
    },
  ];

  return (
    <>
      <div className="rounded-md border border-input bg-surface">
        <div
          role="toolbar"
          aria-label="Định dạng mô tả"
          className="flex flex-wrap gap-1 border-b border-line p-2"
        >
          {tools.map((tool) => (
            <Button
              key={tool.label}
              type="button"
              size="icon"
              variant="outline"
              disabled={!editor || disabled}
              aria-label={tool.label}
              title={tool.label}
              aria-pressed={tool.active}
              className="min-h-11 min-w-11"
              onClick={tool.run}
            >
              <tool.icon aria-hidden="true" className="size-4" />
            </Button>
          ))}
          <Button
            ref={imageButtonRef}
            type="button"
            variant="outline"
            disabled={!editor || disabled}
            onClick={() => setImageOpen(true)}
            className="min-h-11 gap-2"
          >
            <ImagePlus aria-hidden="true" className="size-4" /> Chèn ảnh
          </Button>
        </div>
        <EditorContent editor={editor} />
      </div>
      <p className="mt-2 text-xs text-secondary-text">
        Viết nội dung, dùng thanh công cụ để định dạng hoặc chèn ảnh vào đúng đoạn đang soạn.
      </p>
      <Dialog
        open={imageOpen}
        onOpenChange={(open) => {
          if (!open) closeImage();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chèn ảnh vào mô tả</DialogTitle>
            <DialogDescription>
              Chọn ảnh của sản phẩm và mô tả ảnh để người xem nhận biết nội dung.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <label className="grid gap-2 text-sm font-medium">
              Tệp ảnh
              <Input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const next = event.currentTarget.files?.[0] ?? null;
                  if (
                    next &&
                    (!['image/jpeg', 'image/png', 'image/webp'].includes(next.type) ||
                      next.size > 5 * 1024 * 1024)
                  ) {
                    setError('Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MiB.');
                    setFile(null);
                    return;
                  }
                  setFile(next);
                  onDraftChange(Boolean(next || alt));
                  setError('');
                }}
              />
            </label>
            <label className="grid gap-2 text-sm font-medium">
              Mô tả ảnh
              <Input
                value={alt}
                maxLength={300}
                onChange={(event) => {
                  setAlt(event.target.value);
                  onDraftChange(Boolean(file || event.target.value));
                }}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-error-text">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeImage}>
              Bỏ qua
            </Button>
            <Button type="button" onClick={insertImage}>
              Chèn ảnh
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
