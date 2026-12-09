/* Optional Supabase connection. Blank config keeps the local sample-data demo active. */
(() => {
  const cfg = window.SHIFTLINE_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase?.createClient) return;

  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const terminalKeyName = 'shiftline-terminal-key';
  let terminalToken = localStorage.getItem(terminalKeyName) || '';
  let remoteManager = false;
  let queuedCorrection = null;
  const colors = ['#e9d9c7','#d8e2d1','#d9dcef','#ead7df','#dce4e5','#eee0bd','#d7e3ea'];
  const initials = name => name.split(/\s+/).map(x => x[0]).slice(0,2).join('').toUpperCase();
  const emailFor = login => `${login}@${cfg.loginDomain || 'staff.shiftline.test'}`;
  const setStaff = rows => {
    staff.splice(0, staff.length, ...rows.map((r,i) => ({
      id:r.user_id, login_name:r.login_name, name:r.display_name,
      initials:initials(r.display_name), color:colors[i % colors.length],
      pin:'', rate:Number(r.hourly_rate || 0), active:r.active!==false
    })));
  };
  const setShifts = rows => {
    db.shifts = rows.map(s => ({id:s.id,employeeId:s.employee_id,clockIn:s.clock_in,
      clockOut:s.clock_out,rate:Number(s.hourly_rate || 0),correction:s.corrected}));
  };
  const showError = (id, message) => { $(id).textContent = message; };

  async function syncServerTime() {
    const before=Date.now();const result=await client.rpc('terminal_server_time',{p_terminal_token:terminalToken});const after=Date.now();
    if(!result.error&&result.data)window.SHIFTLINE_SERVER_OFFSET=new Date(result.data).getTime()-(before+after)/2;tick();
  }

  async function loadTerminal() {
    if (!terminalToken) { show('terminal-modal'); return false; }
    const roster = await client.rpc('terminal_roster', {p_terminal_token:terminalToken});
    if (roster.error) {
      localStorage.removeItem(terminalKeyName); terminalToken=''; show('terminal-modal');
      showError('#terminal-error','That terminal key was not accepted. Ask your manager for the setup key.');
      return false;
    }
    setStaff(roster.data || []);
    await syncServerTime();
    const todayRows = await client.rpc('terminal_today', {p_terminal_token:terminalToken});
    if (!todayRows.error) setShifts(todayRows.data || []);
    render();
    return true;
  }

  async function pairTerminal() {
    const value = $('#terminal-key').value.trim();
    if (!value) { showError('#terminal-error','Enter the terminal key to continue.'); return; }
    terminalToken=value;
    const roster = await client.rpc('terminal_roster', {p_terminal_token:terminalToken});
    if (roster.error) { terminalToken=''; showError('#terminal-error','That key was not accepted. Check it and try again.'); return; }
    localStorage.setItem(terminalKeyName,value);
    $('#terminal-key').value=''; hide($('#pair-terminal'));
    setStaff(roster.data || []);
    await syncServerTime();
    const rows=await client.rpc('terminal_today',{p_terminal_token:terminalToken});
    if(!rows.error)setShifts(rows.data||[]);
    render();
  }

  async function remoteClock() {
    const selected=staff.find(x=>x.id===$('#employee').value);
    if(!selected)return;
    const pin=$('#pin').value;
    if(pin.length<6){$('#feedback').textContent='Enter your 6-digit PIN.';$('#feedback').classList.add('error');return;}
    $('#clock-button').disabled=true;
    const signIn=await client.auth.signInWithPassword({email:emailFor(selected.login_name),password:pin});
    if(signIn.error){$('#feedback').textContent='Sign-in failed. Check your name and PIN.';$('#feedback').classList.add('error');buttonState();return;}
    const profile=await client.from('employees').select('user_id,role,active').eq('user_id',signIn.data.user.id).maybeSingle();
    if(profile.error||!profile.data||profile.data.role!=='employee'||!profile.data.active||profile.data.user_id!==selected.id){
      await client.auth.signOut();$('#feedback').textContent='This account is not set up for this employee.';$('#feedback').classList.add('error');buttonState();return;
    }
    const result=await client.rpc('clock_action',{p_terminal_token:terminalToken});
    await client.auth.signOut();
    if(result.error){$('#feedback').textContent=result.error.message.includes('authorized clock terminal')?'This device is not authorized to record attendance.':result.error.message;$('#feedback').classList.add('error');buttonState();return;}
    const item=Array.isArray(result.data)?result.data[0]:result.data;
    $('#feedback').textContent=`${selected.name.split(' ')[0]} ${item.action==='clocked_in'?'clocked in':'clocked out'} at ${time(item.recorded_at)}.`;
    $('#feedback').classList.remove('error');$('#pin').value='';
    await loadTerminal();setTimeout(()=>$('#feedback').textContent='',4000);
  }

  async function loadManagerData() {
    const [people,shifts,audit]=await Promise.all([
      client.from('employees').select('user_id,display_name,login_name,hourly_rate,active').eq('role','employee').order('display_name'),
      client.from('effective_shifts').select('id,employee_id,display_name,clock_in,clock_out,hourly_rate,corrected').order('clock_in',{ascending:false}),
      client.from('manager_audit').select('id,employee_name,manager_name,reason,created_at').order('created_at',{ascending:false}).limit(100)
    ]);
    const err=people.error||shifts.error||audit.error;
    if(err){toast('Could not load manager records: '+err.message);return;}
    setStaff(people.data||[]);setShifts(shifts.data||[]);
    $('#audit-table').innerHTML=(audit.data||[]).map(a=>`<tr><td>${a.employee_name}</td><td>${a.manager_name}</td><td>${new Date(a.created_at).toLocaleString('en-GB')}</td><td>${a.reason}</td></tr>`).join('');
    $('#empty-audit').hidden=(audit.data||[]).length>0;
    remoteManager=true;manager=true;$('#manage-employees').hidden=false;$('#employee-management').hidden=false;render();
  }

  async function remoteManagerLogin() {
    const email=$('#manager-email').value.trim(),password=$('#manager-pin').value;showError('#manager-error','');
    if(!password){showError('#manager-error','Enter the manager password.');return;}
    $('#manager-login').disabled=true;
    const auth=await client.auth.signInWithPassword({email,password});
    $('#manager-login').disabled=false;
    if(auth.error){showError('#manager-error','Sign-in failed. Check the manager account details.');return;}
    const profile=await client.from('employees').select('role,active').eq('user_id',auth.data.user.id).maybeSingle();
    if(profile.error||!profile.data||profile.data.role!=='manager'||!profile.data.active){
      await client.auth.signOut();showError('#manager-error','This account does not have manager access.');return;
    }
    hide($('#manager-login'));$('#manager-pin').value='';toast('Manager access enabled.');await loadManagerData();if(queuedCorrection){const id=queuedCorrection;queuedCorrection=null;correction(id);}
  }

  function fillCorrectionShifts() {
    const employeeId=$('#correct-employee').value,date=$('#correct-date').value;
    const rows=db.shifts.filter(s=>s.employeeId===employeeId&&day(new Date(s.clockIn))===date);
    $('#correct-shift').innerHTML=rows.map(s=>`<option value="${s.id}">${time(s.clockIn)} – ${s.clockOut?time(s.clockOut):'In progress'}</option>`).join('');
    if(!rows.length)showError('#correct-error','No original shift was found for this employee and date.');else showError('#correct-error','');
  }

  async function remoteCorrection() {
    const employeeId=$('#correct-employee').value,date=$('#correct-date').value,start=$('#correct-in').value,end=$('#correct-out').value,rate=Number($('#correct-rate').value),reason=$('#reason').value.trim();
    if(!date||!start||!end||!$('#correct-shift').value||!reason||!Number.isFinite(rate)||rate<0){showError('#correct-error','Complete each field and add a reason.');return;}
    const result=await client.rpc('manager_correct_shift',{p_shift_id:$('#correct-shift').value,p_clock_in:start,p_clock_out:end,p_hourly_rate:rate,p_reason:reason});
    if(result.error){showError('#correct-error',result.error.message);return;}
    hide($('#save-correction'));await loadManagerData();toast('Correction saved. Original clock records remain preserved.');
  }

  correction = function(id) {
    if (!remoteManager) { queuedCorrection=id; show('manager-modal'); return; }
    const person=staff.find(x=>x.id===id)||staff[0];if(!person)return;
    const shift=db.shifts.find(x=>x.employeeId===person.id);
    $('#correct-employee').value=person.id;$('#correct-date').value=shift?day(new Date(shift.clockIn)):today;
    $('#correct-rate').value=person.rate;$('#correct-in').value=shift?time(shift.clockIn):'09:00';
    $('#correct-out').value=shift?.clockOut?time(shift.clockOut):'17:00';
    $('#reason').value='';$('#correct-error').textContent='';fillCorrectionShifts();show('correction-modal');
  };

  // The browser-only sample is disabled once a live database is configured.
  db.shifts=[];db.audit=[];render();
  $('#pair-terminal').onclick=pairTerminal;
  $('#clock-button').onclick=remoteClock;
  $('#manager-login').onclick=remoteManagerLogin;
  $('#save-correction').onclick=remoteCorrection;
  $('#correct-employee').onchange=()=>{const e=staff.find(x=>x.id===$('#correct-employee').value);if(e)$('#correct-rate').value=e.rate;fillCorrectionShifts();};
  $('#correct-date').onchange=fillCorrectionShifts;
  window.remoteEmployeeManager={
    async add(person){
      const button=$('#save-employee');button.disabled=true;showError('#employee-error','Adding employee…');
      const result=await client.functions.invoke(cfg.employeeFunctionName||'create-employee',{body:{name:person.name,login_name:person.login,pin:person.pin,hourly_rate:person.rate}});
      button.disabled=false;
      if(result.error||result.data?.error){showError('#employee-error','Could not add employee: '+(result.data?.error||result.error?.message||'Check the manager setup.'));return;}
      hide(button);$('#new-employee-name').value='';$('#new-employee-login').value='';$('#new-employee-pin').value='';$('#new-employee-rate').value='';toast('Employee added. Share their login and PIN privately.');await loadManagerData();
    },
    async remove(id){
      const result=await client.rpc('manager_set_employee_active',{p_employee_id:id,p_active:false});
      if(result.error){toast('Could not remove employee: '+result.error.message);return;}
      await loadManagerData();toast('Employee removed from the active roster.');
    }
  };
  $('#manager-pin').setAttribute('autocomplete','current-password');
  $('#manager-pin').placeholder='Manager password';
  $('#manager-pin').removeAttribute('maxlength');
  $('#manager-email-field').hidden=false;$('.demo').hidden=true;
  $('#employee').onchange=buttonState;
  $('#pin').oninput=buttonState;
  loadTerminal();
  setInterval(()=>{if(terminalToken&&!remoteManager)loadTerminal();},60000);
  $('.manager-profile').title='Select to sign out of manager access';
  $('.manager-profile').style.cursor='pointer';
  $('.manager-profile').onclick=async()=>{if(!remoteManager)return;await client.auth.signOut();remoteManager=false;manager=false;$('#manage-employees').hidden=true;$('#employee-management').hidden=true;changeView('clock');await loadTerminal();toast('Manager signed out.');};
})();
