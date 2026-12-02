import { useBlocker } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { EditorContent, Node, useEditor, useEditorState } from '@tiptap/react';
import { DOMParser as ProseMirrorDOMParser } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  SquareCode,
  Link as LinkIcon,
  Unlink,
  Undo,
  Redo,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const AttachmentImage = Node.create({
  name: 'attachmentImage',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    src: { default: null },
    alt: { default: '' },
    uploadId: { default: null },
  }),
  parseHTML: () => [
    {
      tag: 'img',
      getAttrs: (element) =>
        /^\/api\/attachments\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/download\?inline=true$/.test(
          element.getAttribute('src') ?? ''
        )
          ? {}
          : false,
    },
  ],
  renderHTML: ({ node }) =>
    node.attrs.uploadId
      ? ['span', { 'data-upload-placeholder': node.attrs.uploadId, role: 'status' }, t('m280')]
      : ['img', { src: node.attrs.src, alt: node.attrs.alt, loading: 'lazy' }],
});

export function RichTextEditor({
  value,
  onChange,
  label,
  disabled = false,
  autoFocus = false,
  taskId,
  onUploadingChange,
}: {
  value: string;
  onChange: (html: string) => void;
  label: string;
  disabled?: boolean;
  autoFocus?: boolean;
  taskId?: string;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const client = useQueryClient();
  const [isUploading, setUploading] = useState(false);
  const uploading = useRef(false);
  const pendingUpload = useRef<Promise<void> | undefined>(undefined);
  useBlocker({
    // Keep the editor alive until inserted images have reached the persistent draft.
    shouldBlockFn: async () => {
      await pendingUpload.current;
      return false;
    },
    enableBeforeUnload: () => uploading.current,
  });
  const [uploadError, setUploadError] = useState('');
  const [isLinkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState('');
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false } }),
      AttachmentImage,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        get placeholder() {
          return t('m204');
        },
      }),
    ],
    content: value,
    autofocus: autoFocus,
    editable: !disabled,
    editorProps: {
      handleDOMEvents: {
        paste: (_view, event) => handleImages(Array.from(event.clipboardData?.files ?? []), event),
        drop: (view, event) => {
          const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          return handleImages(Array.from(event.dataTransfer?.files ?? []), event, position);
        },
      },
      attributes: {
        class: 'rich-text min-h-28 px-3 py-3 outline-none',
        role: 'textbox',
        'aria-label': label,
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor }) => {
      const document = new DOMParser().parseFromString(editor.getHTML(), 'text/html');
      document.querySelectorAll('[data-upload-placeholder]').forEach((node) => node.remove());
      onChange(document.body.innerHTML);
    },
  });
  function handleImages(files: File[], event: Event, position?: number) {
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (!images.length) return false;
    event.preventDefault();
    if (!taskId) {
      setUploadError(t('imageNeedsTask'));
      return true;
    }
    if (!editor || disabled || uploading.current) return true;
    uploading.current = true;
    setUploading(true);
    onUploadingChange?.(true);
    setUploadError('');
    const uploads = images.map((file) => ({ file, id: crypto.randomUUID() }));
    editor
      .chain()
      .focus()
      .setMeta('addToHistory', false)
      .insertContentAt(
        position ?? editor.state.selection.from,
        uploads.map(({ id }) => ({ type: 'attachmentImage', attrs: { uploadId: id } }))
      )
      .run();
    pendingUpload.current = (async () => {
      for (const { file, id } of uploads) {
        try {
          const attachment = await api.uploadAttachment(taskId, file);
          if (
            ![
              'image/png',
              'image/jpeg',
              'image/gif',
              'image/webp',
              'image/avif',
              'image/bmp',
            ].includes(attachment.mimeType)
          )
            throw new Error(t('imagePreviewUnsupported'));
          if (editor.isDestroyed) continue;
          editor.state.doc.descendants((node, pos) => {
            if (node.type.name !== 'attachmentImage' || node.attrs.uploadId !== id) return;
            // Placeholder changes stay out of undo history; undo removes the final image.
            editor
              .chain()
              .deleteRange({ from: pos, to: pos + node.nodeSize })
              .setMeta('addToHistory', false)
              .run();
            editor.commands.insertContentAt(pos, {
              type: 'attachmentImage',
              attrs: {
                src: `/api/attachments/${attachment.id}/download?inline=true`,
                alt: attachment.originalName,
              },
            });
            return false;
          });
        } catch (error) {
          setUploadError(error instanceof Error ? error.message : t('m276'));
          if (!editor.isDestroyed)
            editor.state.doc.descendants((node, pos) => {
              if (node.attrs.uploadId !== id) return;
              editor
                .chain()
                .deleteRange({ from: pos, to: pos + node.nodeSize })
                .setMeta('addToHistory', false)
                .run();
              return false;
            });
        }
      }
      uploading.current = false;
      setUploading(false);
      onUploadingChange?.(false);
      void client.invalidateQueries({ queryKey: keys.attachments(taskId) });
      void client.invalidateQueries({ queryKey: keys.activity(taskId) });
      void client.invalidateQueries({ queryKey: keys.task(taskId) });
    })();
    return true;
  }
  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);
  useEffect(() => {
    if (!editor || editor.isDestroyed || uploading.current || editor.getHTML() === value) return;
    // Read-only HTML attributes added by the server do not change the editor document.
    // Avoid replacing equivalent content, which resets selection and pollutes undo history.
    const document = new DOMParser().parseFromString(value, 'text/html');
    const content = ProseMirrorDOMParser.fromSchema(editor.schema).parse(document.body);
    if (!editor.state.doc.eq(content)) editor.commands.setContent(content, { emitUpdate: false });
  }, [editor, value]);
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor?.isActive('bold'),
      italic: editor?.isActive('italic'),
      underline: editor?.isActive('underline'),
      strike: editor?.isActive('strike'),
      code: editor?.isActive('code'),
      bullet: editor?.isActive('bulletList'),
      ordered: editor?.isActive('orderedList'),
      task: editor?.isActive('taskList'),
      quote: editor?.isActive('blockquote'),
      block: editor?.isActive('codeBlock'),
      link: editor?.isActive('link'),
      heading: [1, 2, 3].find((level) => editor?.isActive('heading', { level })) ?? 0,
    }),
  });
  if (!editor) return null;
  const tools = [
    {
      get label() {
        return t('m205');
      },
      icon: Bold,
      active: active?.bold,
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      get label() {
        return t('m206');
      },
      icon: Italic,
      active: active?.italic,
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      get label() {
        return t('m207');
      },
      icon: Underline,
      active: active?.underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      get label() {
        return t('m208');
      },
      icon: Strikethrough,
      active: active?.strike,
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      get label() {
        return t('m209');
      },
      icon: Code,
      active: active?.code,
      run: () => editor.chain().focus().toggleCode().run(),
    },
    {
      get label() {
        return t('m210');
      },
      icon: List,
      active: active?.bullet,
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      get label() {
        return t('m211');
      },
      icon: ListOrdered,
      active: active?.ordered,
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      get label() {
        return t('m212');
      },
      icon: ListTodo,
      active: active?.task,
      run: () => editor.chain().focus().toggleTaskList().run(),
    },
    {
      get label() {
        return t('m213');
      },
      icon: Quote,
      active: active?.quote,
      run: () => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      get label() {
        return t('m214');
      },
      icon: SquareCode,
      active: active?.block,
      run: () => editor.chain().focus().toggleCodeBlock().run(),
    },
    {
      get label() {
        return t('m215');
      },
      icon: LinkIcon,
      active: active?.link,
      run: () => {
        setHref((editor.getAttributes('link').href as string | undefined) ?? 'https://');
        setLinkOpen(true);
      },
    },
    {
      get label() {
        return t('m216');
      },
      icon: Unlink,
      active: false,
      run: () => editor.chain().focus().unsetLink().run(),
    },
    {
      get label() {
        return t('m086');
      },
      icon: Undo,
      active: false,
      run: () => editor.chain().focus().undo().run(),
    },
    {
      get label() {
        return t('m217');
      },
      icon: Redo,
      active: false,
      run: () => editor.chain().focus().redo().run(),
    },
  ];
  return (
    <div className="rounded-lg border bg-background focus-within:ring-1 focus-within:ring-ring/40">
      <div
        role="toolbar"
        aria-label={t('m218', { v0: label })}
        className="flex flex-wrap items-center gap-0.5 border-b p-1"
      >
        <CompactSelect
          aria-label={t('m219', { v0: label })}
          disabled={disabled}
          className="compact-select w-24 text-xs"
          value={active?.heading ?? 0}
          onChange={(event) => {
            const level = Number(event.target.value);
            if (!level) editor.chain().focus().setParagraph().run();
            else
              editor
                .chain()
                .focus()
                .toggleHeading({ level: level as 1 | 2 | 3 })
                .run();
          }}
        >
          <option value={0}>{t('m053')}</option>
          <option value={1}>{t('m220')}</option>
          <option value={2}>{t('m221')}</option>
          <option value={3}>{t('m222')}</option>
        </CompactSelect>
        {tools.map((tool) => (
          <Button
            key={tool.label}
            type="button"
            size="icon-sm"
            variant="ghost"
            className="size-7 text-muted-foreground aria-pressed:bg-accent"
            title={tool.label}
            aria-label={tool.label}
            aria-pressed={!!tool.active}
            disabled={disabled}
            onClick={tool.run}
          >
            <tool.icon className="size-3.5" />
          </Button>
        ))}
      </div>
      {isLinkOpen && (
        <form
          data-link-form
          className="flex gap-2 border-b p-2"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setLinkOpen(false);
            editor.commands.focus();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!/^(https?:\/\/|mailto:)/i.test(href)) return;
            editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
            setLinkOpen(false);
          }}
        >
          <Input
            autoFocus
            aria-label={t('m223')}
            value={href}
            onChange={(event) => setHref(event.target.value)}
            pattern="(https?://|mailto:).*"
            required
          />
          <Button size="sm" type="submit">
            {t('m224')}{' '}
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setLinkOpen(false)}>
            {t('m086')}{' '}
          </Button>
        </form>
      )}
      <EditorContent editor={editor} />
      {isUploading && (
        <p role="status" className="px-3 pb-3 text-xs text-muted-foreground">
          {t('m280')}
        </p>
      )}
      {uploadError && (
        <p role="alert" className="px-3 pb-3 text-xs text-destructive">
          {uploadError}
        </p>
      )}
    </div>
  );
}
