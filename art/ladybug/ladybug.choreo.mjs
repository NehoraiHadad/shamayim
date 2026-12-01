// A person writes a report: types, picks "idea", sends, and once the send is refused.
export default async (r) => {
  await r.hold(45);
  await r.glide("textarea", 24); await r.click();
  await r.type("השעון קופץ אחרי חצות", 4);
  await r.hold(40);
  await r.glide("input[value=idea]", 20); await r.click(); await r.hold(110);
  await r.glide("textarea", 18); await r.click(); await r.type(" ורעיון לגרף רוח", 4); await r.hold(30);
  await r.glide("button[type=submit]", 20); await r.click(4);
  await r.hold(36); await r.eval(() => document.querySelector("ani-doodle").setState("success")); await r.hold(320);
  await r.eval(() => document.querySelector("ani-doodle").setState("error")); await r.hold(120);
  await r.eval(() => document.querySelector("ani-doodle").setState("bug")); await r.hold(60);
};
