// macOS local preview worker. The input is a disposable copy, never the user's original.
use std::{env,fs,io,process::Command,path::PathBuf,thread,time::Instant};
use std::os::unix::fs::PermissionsExt;

const EXPORT:&str=r#"
on run argv
  set sourcePath to item 1 of argv
  set pdfPath to item 2 of argv
  set uniqueName to item 3 of argv
  with timeout of 150 seconds
    tell application "Microsoft PowerPoint"
      repeat 200 times
        if exists presentation uniqueName then exit repeat
        delay 0.1
      end repeat
      set deck to presentation uniqueName
      if (full name of deck as text) is not sourcePath then error "Wrong document"
      try
        save deck in POSIX file pdfPath as save as PDF
      on error msg
        close deck saving no
        error msg
      end try
      close deck saving no
    end tell
  end timeout
end run
"#;

fn run(cmd:&mut Command)->io::Result<()> {
    if cmd.status()?.success(){Ok(())}else{Err(io::Error::other("Render failed"))}
}
fn main()->io::Result<()> {
    let start=Instant::now();
    let dir=PathBuf::from(env::args().nth(1).unwrap()).canonicalize()?;
    fs::set_permissions(&dir,fs::Permissions::from_mode(0o700))?;
    let count:usize=env::args().nth(2).unwrap().parse().unwrap();
    if !(1..=300).contains(&count){return Err(io::Error::other("Slide count out of range"))}
    let name=format!("Coursework-{}.pptx",std::process::id());
    let input=dir.join(&name);
    let pdf=dir.join(format!("{}.pdf",name));
    fs::File::create_new(&pdf)?;
    fs::rename(dir.join("input.pptx"),&input)?;
    run(Command::new("/usr/bin/open").args(["-g","-a","Microsoft PowerPoint"]).arg(&input))?;
    run(Command::new("/usr/bin/osascript").arg("-e").arg(EXPORT).arg(&input).arg(&pdf).arg(name))?;
    fs::remove_file(input)?;
    eprintln!("PowerPoint export {:?}",start.elapsed());
    let info=Command::new("pdfinfo").arg(&pdf).output()?;
    let actual=String::from_utf8_lossy(&info.stdout).lines().find_map(|line|line.strip_prefix("Pages:")?.trim().parse::<usize>().ok());
    if actual!=Some(count){return Err(io::Error::other("PowerPoint skipped slides"))}
    let workers=thread::available_parallelism()?.get().min(4).min(count);
    thread::scope(|scope|{
        let mut handles=Vec::new();
        for i in 0..workers {
            let dir=&dir;
            let pdf=&pdf;
            handles.push(scope.spawn(move ||->io::Result<()> {
                for page in (1+i..=count).step_by(workers){
                    let n=page.to_string();
                    run(Command::new("pdftoppm").args(["-f",&n,"-l",&n,"-singlefile","-scale-to","1600","-png"]).arg(pdf).arg(dir.join(n)))?;
                }
                Ok(())
            }));
        }
        for h in handles {h.join().unwrap()?}
        Ok::<(),io::Error>(())
    })?;
    fs::remove_file(pdf)?;
    eprintln!("All pages {:?}",start.elapsed());
    Ok(())
}
