import { useState } from "react";
import { api, lockLocalSession } from "../auth/session";
import { useConfirm } from "../shared/ConfirmDialog";
import { lockEvidenceViews } from "./privacy";

type Device = { id: string; device_label: string | null; current: boolean; created_at: string };
type Page = { items: Device[]; pagination: {next_cursor:string|null} };

export function AccountControls() {
  const [dialog, ask] = useConfirm();
  const [devices,setDevices] = useState<Device[] | null>(null);
  const [next,setNext] = useState<string|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [deleting,setDeleting] = useState(false);
  async function run(action:()=>Promise<void>) {
    setError(""); setMessage(""); setBusy(true);
    try {await action();}
    catch {setError("Could not complete the request. Check your connection and try again.");}
    finally {setBusy(false);}
  }
  function load(cursor:string|null=null) {
    void run(async()=>{
      const result=await api<Page>("/auth/sessions"+(cursor ? "?cursor="+encodeURIComponent(cursor) : ""));
      setNext(result.pagination.next_cursor);
      setDevices(prev=>[...(cursor && prev ? prev : []),...result.items]);
    });
  }
  function download() {
    void run(async()=>{
      const profile=await api<unknown>("/users/me");
      const url=URL.createObjectURL(new Blob([JSON.stringify(profile,null,2)],{type:"application/json"}));
      const link=document.createElement("a");
      link.href=url;link.download="profile.json";link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    });
  }
  return <section className="panel phase-panel">
    <h2>Account access</h2>
    <button className="soft-button" disabled={busy} onClick={()=>load()}>{devices ? "Refresh sessions" : "View active sessions"}</button>
    {devices?.map(item=><div className="pc-device" key={item.id}>
      <strong>{item.device_label || "Browser"}</strong>
      <small>{new Date(item.created_at).toLocaleString()}</small>
      {item.current ? <span>This session</span> :
        <button className="soft-button" disabled={busy} onClick={()=>ask({title:"End this session?",
          description:"This device will need to sign in again. Local files remain.",
          confirmLabel:"End session",onConfirm:()=>void run(async()=>{
            await api("/auth/sessions/"+item.id,{method:"DELETE"});
            setDevices(null);setNext(null);setMessage("Session ended.");
            load();
          })})}>End session</button>}
    </div>)}
    {next && <button className="soft-button" disabled={busy} onClick={()=>load(next)}>Load more</button>}
    <button className="soft-button" disabled={busy} onClick={()=>ask({title:"Export profile and settings",
      description:"This saves an unencrypted JSON file on this device. Cases and evidence are excluded.",
      confirmLabel:"Download",onConfirm:download})}>Export profile and settings</button>
    <button className="soft-button pc-danger" disabled={busy} aria-expanded={deleting} onClick={()=>setDeleting(!deleting)}>Delete my account</button>
    {deleting && <form className="phase-form" onSubmit={e=>{
      e.preventDefault();
      const form=e.currentTarget;
      ask({title:"Permanently delete account?", description:"Your account and server records will be deleted. This cannot be undone.",
        confirmLabel:"Delete permanently",onConfirm:()=>void run(async()=>{
          const password=new FormData(form).get("password");
          form.reset();
          try {await api("/users/me",{method:"DELETE",body:JSON.stringify({password})});}
          catch {setError("Deletion could not be confirmed. Check your password and connection.");return;}
          lockEvidenceViews();lockLocalSession();location.replace("/login");
        })});
    }}>
      <p>Export anything you need first. Local encrypted evidence may become inaccessible. Downloads and browser storage remain.</p>
      <label>Current password<input name="password" type="password" autoComplete="current-password" required maxLength={128} disabled={busy}/></label>
      <button className="button danger" disabled={busy}>Review deletion</button>
      <button type="button" className="soft-button" disabled={busy} onClick={()=>setDeleting(false)}>Cancel</button>
    </form>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {dialog}
  </section>;
}
