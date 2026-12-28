-- Pocket Server / CC:Tweaked. The credential is local to this computer.
-- Only the explicitly configured bridges and channels participate.
local configFile = "/pocket.json"
local function read(path)
  local file = assert(fs.open(path, "rb"), "Missing " .. path)
  local data = file.readAll()
  file.close()
  return data
end
local function save(path, value)
  local file = assert(fs.open(path, "wb"), "Disk unavailable")
  file.write(value)
  file.close()
end
local function json(value) return textutils.serializeJSON(value, {unicode_strings=true}) end
local function array(t) if #t == 0 then return textutils.empty_json_array end return t end
local config = assert(textutils.unserializeJSON(read(configFile)), "Invalid pocket.json")
assert(type(config.gateway) == "string" and #config.token >= 40, "Check gateway and token")
assert(config.endpoint:match("^https://") or config.endpoint:match("^http://127%.0%.0%.1:%d+$"), "Use loopback or HTTPS")
assert(http and http.post, "Enable CC:Tweaked HTTP")
local interval = math.max(1,math.min(5, tonumber(config.interval) or 2))
local instance=string.format("%d-%d-%d",os.getComputerID(),os.epoch("utc"),math.random(0,99999999))
local bindings, allowed = {}, {}
for _, name in ipairs(config.sides or {}) do allowed[name] = true end
local status, lastMessage
local function display(message)
  if message == lastMessage then return end
  lastMessage = message
  term.setBackgroundColor(colors.black)
  term.clear()
  term.setCursorPos(1,1)
  term.setTextColor(colors.yellow)
  print("POCKET SERVER   /   AFN")
  term.setTextColor(colors.white)
  print(config.gateway .. "   #" .. os.getComputerID())
  print(message)
  save("/pocket.status",message)
end

local function post(action, body)
  body.gateway = config.gateway
  body.instance = instance
  local response, err, failed = http.post({
    url = config.endpoint .. "/api/gateway/" .. action,
    headers = { ["Content-Type"]="application/json", ["Authorization"]="Bearer " .. config.token },
    body=json(body), redirect=false, binary=true, timeout=8
  })
  if not response then
    local reason = err or "connection failed"
    if failed then
      local code=failed.getResponseCode()
      reason = code==409 and action=="sync" and "Gateway already in use" or ("HTTP " .. code)
      failed.close()
    end
    return nil, reason
  end
  local bytes = response.readAll()
  response.close()
  local data = textutils.unserializeJSON(bytes)
  if not data or not data.ok or data.gateway ~= config.gateway then return nil, "Invalid server response" end
  return data
end

local function scan()
  local devices, index = {}, {}
  local names = peripheral.getNames()
  table.sort(names)
  for _,side in ipairs(names) do
    if (not next(allowed) or allowed[side]) and peripheral.hasType(side,"afn_bridge") and #devices < 16 then
      local bridge = peripheral.wrap(side)
      local ok, rows = pcall(bridge.listChannels)
      if ok and type(rows) == "table" then
        local seen = {}
        for _, row in ipairs(rows) do
          if type(row.name) == "string" and #seen < 128 then
            local name = row.name
            seen[#seen+1] = name
            index[name] = index[name] or {}
            table.insert(index[name], {side=side, bridge=bridge, row=row})
          end
        end
        devices[#devices+1] = {side=side,channels=array(seen)}
      end
    end
  end
  return devices,index
end
local function target(index,binding)
  local found
  for _, match in ipairs(index[binding.name] or {}) do
    if binding.side == "" or binding.side == match.side then
      if found then return nil,"ambiguous_bridge" end
      found = match
    end
  end
  if not found then return nil,"missing_channel" end
  return found
end
local function snapshot(index)
  local data = {}
  for _, b in ipairs(bindings) do
    local match,err = target(index,b)
    local out = {id=b.id,name=b.name,version=b.version,side=b.side,error=err}
    if match then
      local row = match.row
      out.side=match.side
      out.present=row.value_present==true
      out.active=row.active==true
      out.receiving=row.receive_enabled==true
      out.strength=row.strength or 0
      out.revision=row.value_revision or 0
      if b.read == false then
        out.deferred=true
      elseif out.present then
        out.value = row.channel_value
        if out.value == nil then
          local v=match.bridge.getChannelValue(row.name)
          if v then out.value=v.value end
        end
        if b.type=="number" and type(out.value)=="table" and #out.value==1 then out.value=out.value[1] end
      end
    end
    data[#data+1]=out
  end
  return array(data)
end

local function checked(result)
  if type(result) ~= "table" or result.success ~= true then
    return false, type(result)=="table" and result.error or "invalid_afn_result"
  end
  return true
end
local function apply(command,index)
  local b
  for _, candidate in ipairs(bindings) do
    if candidate.id == command.channel then b = candidate; break end
  end
  if not b or not b.writable or b.version ~= command.version or b.name ~= command.binding or b.side ~= command.side then
    return false,"binding_changed"
  end
  local dest,err = target(index,b)
  if not dest then return false,err end
  local bridge = dest.bridge
  local name = b.name
  local strength = command.strength
  if strength ~= nil and (type(strength) ~= "number" or strength%1~=0 or strength < 0 or strength > 15) then
    return false,"invalid_strength"
  end
  local dispatch = command.kind == "channel.dispatch"
  if dispatch or command.kind == "channel.pulse" then
    local ticks = command.ticks
    if not strength or strength < 1 or type(ticks)~="number" or ticks%1~=0 or ticks < 1 or ticks > 1200 then
      return false,"invalid_pulse"
    end
    if not dispatch then return checked(bridge.pulse(name,strength,ticks)) end
  end
  local wrote = false
  if dispatch or command.kind == "channel.write" then
    local result
    if command.expectedRevision ~= nil then
      result = bridge.setChannelValue(name,command.value,command.expectedRevision)
    else
      result = bridge.setChannelValue(name,command.value)
    end
    local ok,problem = checked(result)
    if not ok then return false,problem end
    if strength == nil then return true end
    wrote = true
  elseif command.kind ~= "channel.signal" then
    return false,"unknown_command"
  end
  if strength == nil then return false,"missing_strength" end
  local ok,problem
  if dispatch then ok,problem=checked(bridge.pulse(name,strength,command.ticks))
  elseif strength == 0 then ok,problem=checked(bridge.clear(name))
  else ok,problem=checked(bridge.set(name,strength)) end
  if wrote and not ok then return false,"value_written_signal_failed " .. tostring(problem) end
  return ok,problem
end

-- Write ahead before touching the bridge. After a power loss we report
-- uncertainty instead of firing a pulse a second time.
local journal = "/.pocket-receipts"
if not fs.exists(journal) then fs.makeDir(journal) end
local function execute(c,index)
  assert(c.id:match("^cmd%-%x+%-%x+%-%x+%-%x+%-%x+$"),"Invalid command id")
  local path=journal .. "/" .. c.id
  local result
  if fs.exists(path) then
    local ok,prior=pcall(function() return textutils.unserializeJSON(read(path)) end)
    if ok and type(prior)=="table" and type(prior.ok)=="boolean" then result=prior
    else result={ok=false,uncertain=true,error="interrupted_before_receipt"} end
  else
    save(path,"{}")
    local ran,accepted,reason = pcall(apply,c,index)
    if ran then result={ok=accepted==true,error=reason}
    else result={ok=false,uncertain=true,error="afn_call_interrupted"} end
    save(path,json(result))
  end
  result.id=c.id;result.lease=c.lease
  local ack,err=post("ack",result)
  if not ack then return false,err end
  return true
end
local lastClean = 0
local function tidy()
  local now=os.epoch("utc")
  if now-lastClean < 60000 then return end
  lastClean=now
  for _,name in ipairs(fs.list(journal)) do
    if name:match("^cmd%-%x+%-%x+%-%x+%-%x+%-%x+$") then
      local path=journal.."/"..name
      local attr=fs.attributes(path)
      if attr and not attr.isDir and now-attr.modified>900000 then fs.delete(path) end
    end
  end
end

local function cycle()
  tidy()
  local devices,index = scan()
  if config.labLamp then
    local rx = target(index,{name="rx:factory",side=""})
    local side = peripheral.hasType("left","afn_bridge") and "right" or "left"
    redstone.setOutput(side,rx ~= nil and rx.row.active==true)
  end
  local data,err=post("sync",{computer=os.getComputerID(),devices=array(devices),channels=snapshot(index)})
  if not data then return nil,err end
  bindings = data.channels or {}
  for _, command in ipairs(data.commands or {}) do
    local done,why=execute(command,index)
    if not done then return nil,why end
  end
  local lines={"Online    Bridges " .. #devices .. "    Channels " .. #bindings}
  for _,b in ipairs(bindings) do
    local dest,issue=target(index,b)
    lines[#lines+1]=string.format("%-19s %s", b.name:sub(1,19),dest and (dest.side.."  "..tostring(dest.row.strength)) or issue)
  end
  display(table.concat(lines,"\n"))
  return true,#(data.commands or {})>0
end
display("Connecting...")
local backoff=1
while true do
  local ok,success,detail = pcall(cycle)
  if ok and success then backoff=1; sleep(detail and 0.15 or interval)
  else
    local problem=tostring(ok and detail or success)
    if problem=="Terminated" then return end
    display(("Offline   "..problem):sub(1,200))
    sleep(backoff)
    backoff=math.min(30,backoff*2)
  end
end
