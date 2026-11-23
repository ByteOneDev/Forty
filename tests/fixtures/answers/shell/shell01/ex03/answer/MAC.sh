ifconfig | grep ether | sed 's/.*ether //' | cut -d' ' -f1
