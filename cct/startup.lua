-- Only the isolated lab includes lab_setup.lua.
if fs.exists("/lab_setup.lua") and not fs.exists("/.lab-ready") then
  local ok,why=pcall(dofile,"/lab_setup.lua")
  if not ok then
    local out=fs.open("/lab-error.txt","w")
    out.write(tostring(why))
    out.close()
    printError(why)
  end
end
dofile("/afn_gateway.lua")
