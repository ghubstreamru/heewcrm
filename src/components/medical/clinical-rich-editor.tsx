import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Node, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import {
  Bold, Heading2, ImagePlus, Italic, Link2, List, ListOrdered, Loader2,
  Quote, Redo2, Strikethrough, Undo2, Video,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ClinicalVideo = Node.create({
  name: "clinicalVideo",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null }, controls: { default: true }, preload: { default: "metadata" } };
  },
  parseHTML() { return [{ tag: "video[src]" }]; },
  renderHTML({ HTMLAttributes }) {
    return ["video", mergeAttributes(HTMLAttributes, { controls: "", preload: "metadata" })];
  },
});

async function uploadClinicalMedia(petId:number,contextType:string,contextId:string|number|undefined,file:File) {
  const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("Не удалось прочитать файл"));reader.readAsDataURL(file)});
  const response=await fetch(`/api/pets/${petId}/media`,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({fileName:file.name,mimeType:file.type,dataUrl,contextType,contextId})});
  const payload=await response.json(); if(!response.ok)throw new Error(payload.error||"Не удалось загрузить вложение"); return payload.media as {url:string;mimeType:string};
}

export function ClinicalRichEditor({value,onChange,petId,contextType,contextId,disabled=false,minHeight="160px",placeholder="Введите клиническую информацию…"}:{value:string;onChange:(html:string)=>void;petId:number;contextType:string;contextId?:string|number;disabled?:boolean;minHeight?:string;placeholder?:string}) {
  const inputRef=useRef<HTMLInputElement>(null); const [uploading,setUploading]=useState(false);
  const editor=useEditor({
    extensions:[StarterKit.configure({heading:{levels:[2,3]},link:false}),Link.configure({openOnClick:false,autolink:true}),Image.configure({allowBase64:false,resize:{enabled:true}}),ClinicalVideo],
    content:value||"<p></p>",editable:!disabled,
    editorProps:{attributes:{class:"clinical-editor-content outline-none px-3 py-3"}},
    onUpdate:({editor:current})=>onChange(current.getHTML()),
  },[petId,contextType]);
  useEffect(()=>{if(!editor)return;editor.setEditable(!disabled)},[disabled,editor]);
  useEffect(()=>{if(!editor)return;const next=value||"<p></p>";if(editor.getHTML()!==next)editor.commands.setContent(next,{emitUpdate:false})},[editor,value]);
  const addFile=async(file?:File)=>{if(!file||!editor)return;const isVideo=file.type.startsWith("video/");const max=isVideo?25:10;if(file.size>max*1024*1024){toast.error(`${isVideo?"Видео":"Изображение"} должно быть не больше ${max} МБ`);return}setUploading(true);try{const media=await uploadClinicalMedia(petId,contextType,contextId,file);if(media.mimeType.startsWith("image/"))editor.chain().focus().setImage({src:media.url,alt:file.name,title:file.name}).run();else editor.chain().focus().insertContent({type:"clinicalVideo",attrs:{src:media.url,controls:true,preload:"metadata"}}).run();toast.success("Вложение добавлено")}catch(error){toast.error(error instanceof Error?error.message:"Ошибка загрузки")}finally{setUploading(false);if(inputRef.current)inputRef.current.value=""}};
  const link=()=>{if(!editor)return;const current=editor.getAttributes("link").href||"";const href=window.prompt("Ссылка",current);if(href===null)return;if(!href)editor.chain().focus().unsetLink().run();else editor.chain().focus().extendMarkRange("link").setLink({href}).run()};
  if(!editor)return <div className="min-h-32 animate-pulse rounded-lg border bg-muted/30"/>;
  return <div className={cn("overflow-hidden rounded-lg border bg-background",disabled&&"bg-muted/20")}>
    {!disabled&&<div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/30 p-1.5">
      <Tool title="Жирный" active={editor.isActive("bold")} onClick={()=>editor.chain().focus().toggleBold().run()} icon={Bold}/><Tool title="Курсив" active={editor.isActive("italic")} onClick={()=>editor.chain().focus().toggleItalic().run()} icon={Italic}/><Tool title="Зачёркнутый" active={editor.isActive("strike")} onClick={()=>editor.chain().focus().toggleStrike().run()} icon={Strikethrough}/><Tool title="Заголовок" active={editor.isActive("heading",{level:2})} onClick={()=>editor.chain().focus().toggleHeading({level:2}).run()} icon={Heading2}/><Tool title="Маркированный список" active={editor.isActive("bulletList")} onClick={()=>editor.chain().focus().toggleBulletList().run()} icon={List}/><Tool title="Нумерованный список" active={editor.isActive("orderedList")} onClick={()=>editor.chain().focus().toggleOrderedList().run()} icon={ListOrdered}/><Tool title="Цитата" active={editor.isActive("blockquote")} onClick={()=>editor.chain().focus().toggleBlockquote().run()} icon={Quote}/><Tool title="Ссылка" active={editor.isActive("link")} onClick={link} icon={Link2}/><span className="mx-1 h-5 w-px bg-border"/><Tool title="Отменить" onClick={()=>editor.chain().focus().undo().run()} icon={Undo2}/><Tool title="Повторить" onClick={()=>editor.chain().focus().redo().run()} icon={Redo2}/><Button type="button" variant="ghost" size="sm" className="h-8 gap-1 px-2" disabled={uploading} onClick={()=>inputRef.current?.click()}>{uploading?<Loader2 className="size-4 animate-spin"/>:<><ImagePlus className="size-4"/><Video className="size-4"/></>}<span className="hidden sm:inline">Фото / видео</span></Button><input ref={inputRef} hidden type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={event=>addFile(event.target.files?.[0])}/>
    </div>}
    <div style={{minHeight}} className="relative [&_.clinical-editor-content]:min-h-[inherit] [&_.clinical-editor-content_p]:my-1.5 [&_.clinical-editor-content_h2]:my-2 [&_.clinical-editor-content_h2]:text-lg [&_.clinical-editor-content_h2]:font-semibold [&_.clinical-editor-content_h3]:font-semibold [&_.clinical-editor-content_ul]:list-disc [&_.clinical-editor-content_ul]:pl-6 [&_.clinical-editor-content_ol]:list-decimal [&_.clinical-editor-content_ol]:pl-6 [&_.clinical-editor-content_blockquote]:border-l-2 [&_.clinical-editor-content_blockquote]:pl-3 [&_.clinical-editor-content_blockquote]:text-muted-foreground [&_.clinical-editor-content_img]:my-3 [&_.clinical-editor-content_img]:max-h-[420px] [&_.clinical-editor-content_img]:max-w-full [&_.clinical-editor-content_img]:rounded-lg [&_.clinical-editor-content_video]:my-3 [&_.clinical-editor-content_video]:max-h-[420px] [&_.clinical-editor-content_video]:w-full [&_.clinical-editor-content_video]:rounded-lg [&_.clinical-editor-content_a]:text-primary [&_.clinical-editor-content_a]:underline"><EditorContent editor={editor}/>{!value&&<span className="pointer-events-none absolute left-3 top-3 text-sm text-muted-foreground">{placeholder}</span>}</div>
  </div>;
}

function Tool({title,active=false,onClick,icon:Icon}:{title:string;active?:boolean;onClick:()=>void;icon:typeof Bold}) { return <Button type="button" variant={active?"secondary":"ghost"} size="icon-sm" title={title} aria-label={title} onClick={onClick}><Icon className="size-4"/></Button> }

export function ClinicalRichContent({html,className}:{html:string;className?:string}) {
  const content=String(html||""); const markup=/<[a-z][\s\S]*>/i.test(content)?content:content.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\n/g,"<br>");
  return <div className={cn("clinical-rich-content text-sm [&_p]:my-1.5 [&_h2]:my-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_img]:my-3 [&_img]:max-h-[520px] [&_img]:max-w-full [&_img]:rounded-lg [&_video]:my-3 [&_video]:max-h-[520px] [&_video]:w-full [&_video]:rounded-lg [&_a]:text-primary [&_a]:underline",className)} dangerouslySetInnerHTML={{__html:markup}}/>;
}

// eslint-disable-next-line react/only-export-components
export function clinicalTextPreview(value:string) {
  let raw = "";
  if (typeof document !== "undefined") {
    const element = document.createElement("div");
    element.innerHTML = String(value || "");
    element.querySelectorAll("p, br, div, li, h1, h2, h3, h4").forEach((node) => {
      if (node.tagName === "BR") node.replaceWith("\n");
      else node.append("\n");
    });
    raw = element.textContent || "";
  } else {
    raw = String(value || "")
      .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, "\n")
      .replace(/<[^>]*>/g, " ");
  }
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    // Убираем пустые заголовки шаблонов вида «Причина обращения:» без значения после двоеточия
    .filter((line) => !/^[^:]{2,60}:\s*[-—–.]?\s*$/.test(line));
  return lines.join(" · ").replace(/\s+/g, " ").trim();
}
